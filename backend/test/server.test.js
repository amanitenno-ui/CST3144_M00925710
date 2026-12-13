const assert = require('node:assert/strict')
const { after, before, test } = require('node:test')
const { once } = require('node:events')
const { app, setCollectionsForTests } = require('../server')

// Small in-memory stand-in for the Mongo collection methods these route tests need.
class MemoryCollection {
    constructor(documents = []) {
        this.documents = documents
    }

    find() {
        return { toArray: async () => this.documents.map(document => ({ ...document })) }
    }

    async findOne(query) {
        return this.documents.find(document => Object.entries(query).every(([key, value]) => document[key] === value)) || null
    }

    async updateOne(query, update) {
        const document = await this.findOne(query)
        if (!document) return { matchedCount: 0 }
        Object.assign(document, update.$set)
        return { matchedCount: 1 }
    }

    async insertOne(document) {
        if (document.email && this.documents.some(existing => existing.email === document.email)) {
            const error = new Error('Duplicate email')
            error.code = 11000
            throw error
        }
        const insertedId = `memory-order-${this.documents.length + 1}`
        this.documents.push({ ...document, _id: insertedId })
        return { insertedId }
    }

    async deleteOne(query) {
        const index = this.documents.findIndex(document => Object.entries(query).every(([key, value]) => document[key] === value))
        if (index < 0) return { deletedCount: 0 }
        this.documents.splice(index, 1)
        return { deletedCount: 1 }
    }
}

let baseUrl
let server
let lessons
let orders
let users
let sessions

before(async () => {
    // Seed predictable documents and inject them before starting a temporary local HTTP server.
    lessons = new MemoryCollection([
        { id: 1001, subject: 'Computer Science', teacher: 'Aisha Khan', location: 'Hendon', schedule: 'Monday 4pm', price: 25, availability: 5 },
        { id: 1002, subject: 'Mathematics', teacher: 'Daniel Roberts', location: 'Wembley', schedule: 'Tuesday 4pm', price: 20, availability: 1 }
    ])
    orders = new MemoryCollection()
    users = new MemoryCollection()
    sessions = new MemoryCollection()
    setCollectionsForTests({
        lessons,
        orders,
        teachers: new MemoryCollection([{ id: 2001, firstName: 'Aisha', lastName: 'Khan', lessonIds: [1001] }]),
        users,
        sessions
    })
    server = app.listen(0)
    await once(server, 'listening')
    baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
    if (server) await new Promise(resolve => server.close(resolve))
})

test('lessons, teacher search, order validation, and lesson updates work via REST routes', async () => {
    // Exercise routes over HTTP so request parsing, status codes, and JSON responses are included.
    const lessonsResponse = await fetch(`${baseUrl}/lessons`)
    assert.equal(lessonsResponse.status, 200)
    assert.equal((await lessonsResponse.json()).length, 2)

    const teachersResponse = await fetch(`${baseUrl}/teachers`)
    assert.equal(teachersResponse.status, 200)
    assert.equal((await teachersResponse.json())[0].firstName, 'Aisha')

    const searchResponse = await fetch(`${baseUrl}/search?q=Daniel`)
    assert.equal(searchResponse.status, 200)
    assert.deepEqual((await searchResponse.json()).map(lesson => lesson.id), [1002])

    const invalidOrder = await fetch(`${baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Jane Doe', telephone: '+2301234567', lessonIds: [1001] })
    })
    assert.equal(invalidOrder.status, 400)
    assert.equal(orders.documents.length, 0)

    const unavailableOrder = await fetch(`${baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Jane Doe', telephone: '2301234567', lessonIds: [1002, 1002] })
    })
    assert.equal(unavailableOrder.status, 409)
    assert.equal(orders.documents.length, 0)

    const acceptedOrder = await fetch(`${baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Jane Doe', telephone: '2301234567', lessonIds: [1001, 1001] })
    })
    assert.equal(acceptedOrder.status, 201)
    const order = await acceptedOrder.json()
    assert.equal(order.acknowledged, true)
    assert.equal(orders.documents[0].quantities[1001], 2)

    const updateResponse = await fetch(`${baseUrl}/lessons/1001`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ availability: 3 })
    })
    assert.equal(updateResponse.status, 200)
    assert.equal((await updateResponse.json()).lesson.availability, 3)
})

test('registration stores hashed user records in the database and login uses them', async () => {
    // Confirm account persistence behavior and bearer-session logout without using Atlas.
    const signup = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Jane Doe', email: 'Jane@example.com', telephone: '+2301234567', password: 'ExamplePass1!' })
    })
    assert.equal(signup.status, 201)
    const registered = await signup.json()
    assert.ok(registered.token)
    assert.equal(users.documents.length, 1)
    assert.equal(users.documents[0].email, 'jane@example.com')
    assert.notEqual(users.documents[0].passwordHash, 'ExamplePass1!')
    assert.equal(users.documents[0].password, undefined)
    assert.equal(sessions.documents.length, 1)
    assert.notEqual(sessions.documents[0].tokenHash, registered.token)

    const login = await fetch(`${baseUrl}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'JANE@example.com', password: 'ExamplePass1!' })
    })
    assert.equal(login.status, 200)
    const loggedIn = await login.json()
    assert.ok(loggedIn.token)
    assert.equal(sessions.documents.length, 2)

    const duplicate = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Jane Doe', email: 'jane@example.com', telephone: '+2301234567', password: 'ExamplePass1!' })
    })
    assert.equal(duplicate.status, 409)

    const logout = await fetch(`${baseUrl}/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${loggedIn.token}` }
    })
    assert.equal(logout.status, 200)
    assert.equal(sessions.documents.length, 1)

    const loggedOutRequest = await fetch(`${baseUrl}/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${loggedIn.token}` }
    })
    assert.equal(loggedOutRequest.status, 401)
})
