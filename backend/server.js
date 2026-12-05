const express = require('express')
const cors = require('cors')
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { MongoClient } = require('mongodb')
require('dotenv').config({ path: path.join(__dirname, 'config.env') })

const app = express()
const PORT = process.env.PORT || 3000
const usersFile = path.join(__dirname, 'users.json')
const sessions = new Map()
let mongoClient
let lessonsCollection
let ordersCollection
let teachersCollection

function loadUsers() {
    if (!fs.existsSync(usersFile)) return []
    try {
        return JSON.parse(fs.readFileSync(usersFile, 'utf8'))
    } catch (error) {
        console.error('Could not read users.json:', error.message)
        return []
    }
}

function saveUsers(users) {
    fs.writeFileSync(usersFile, JSON.stringify(users, null, 2))
}

function createSession(user, response) {
    const token = crypto.randomBytes(32).toString('hex')
    sessions.set(token, user.id)
    response.json({
        token,
        user: { name: user.name, email: user.email, telephone: user.telephone }
    })
}

function requireLogin(request, response, next) {
    const token = (request.headers.authorization || '').replace(/^Bearer\s+/i, '')
    const userId = sessions.get(token)
    if (!userId) return response.status(401).json({ error: 'Please log in to continue.' })
    request.user = loadUsers().find(user => user.id === userId)
    if (!request.user) return response.status(401).json({ error: 'Account not found. Please log in again.' })
    next()
}

// Log each incoming request before it reaches a route.
app.use((request, response, next) => {
    console.log(`${new Date().toISOString()} ${request.method} ${request.originalUrl}`)
    next()
})

// The coursework frontend may be opened locally or hosted on GitHub Pages.
app.use(cors())
app.use(express.json())

// Account details are stored in users.json; passwords are saved as salted hashes.
app.post('/register', (request, response) => {
    const { name, email, telephone, password } = request.body || {}
    if (![name, email, telephone, password].every(value => typeof value === 'string' && value.trim())) {
        return response.status(400).json({ error: 'Name, email, telephone, and password are required.' })
    }
    if (!/^[A-Za-z ]+$/.test(name.trim())) {
        return response.status(400).json({ error: 'Name can contain letters and spaces only.' })
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        return response.status(400).json({ error: 'Enter a valid email address.' })
    }
    if (!/^\+\d{6,15}$/.test(telephone.trim())) {
        return response.status(400).json({ error: 'Enter a phone number with a country code and 5 to 14 digits.' })
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(password)) {
        return response.status(400).json({ error: 'Password needs 8 characters, uppercase and lowercase letters, a number, and a special character.' })
    }

    const users = loadUsers()
    const normalizedEmail = email.trim().toLowerCase()
    if (users.some(user => user.email === normalizedEmail)) {
        return response.status(409).json({ error: 'An account with this email already exists. Please log in.' })
    }

    const salt = crypto.randomBytes(16).toString('hex')
    const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex')
    const user = {
        id: crypto.randomUUID(),
        name: name.trim(),
        email: normalizedEmail,
        telephone: telephone.trim(),
        salt,
        passwordHash
    }
    users.push(user)
    saveUsers(users)
    response.status(201)
    createSession(user, response)
})

app.post('/login', (request, response) => {
    const { email, password } = request.body || {}
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        return response.status(400).json({ error: 'Email and password are required.' })
    }

    const user = loadUsers().find(account => account.email === email.trim().toLowerCase())
    if (!user) return response.status(401).json({ error: 'Email or password is incorrect.' })
    const submittedHash = crypto.scryptSync(password, user.salt, 64)
    const savedHash = Buffer.from(user.passwordHash, 'hex')
    if (submittedHash.length !== savedHash.length || !crypto.timingSafeEqual(submittedHash, savedHash)) {
        return response.status(401).json({ error: 'Email or password is incorrect.' })
    }

    createSession(user, response)
})

app.post('/logout', requireLogin, (request, response) => {
    const token = request.headers.authorization.replace(/^Bearer\s+/i, '')
    sessions.delete(token)
    response.json({ message: 'Logged out.' })
})

// Search runs on the server across lesson details, then sends matches to the front end as JSON.
app.get('/search', async (request, response) => {
    const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const term = normalize(request.query.q || '').trim()
    if (!term) return response.json([])
    try {
        const allLessons = await lessonsCollection.find({}).toArray()
        const matches = allLessons.filter(lesson =>
            [lesson.subject, lesson.location, lesson.teacher, lesson.schedule, lesson.price, lesson.availability, lesson.id]
                .some(value => normalize(value).includes(term))
        )
        response.json(matches)
    } catch (error) {
        console.error('Could not search lessons:', error.message)
        response.status(500).json({ error: 'Could not search lessons.' })
    }
})

// Teacher records link a named teacher to one or more lesson IDs.
app.get('/teachers', async (request, response) => {
    try {
        response.json(await teachersCollection.find({}).toArray())
    } catch (error) {
        console.error('Could not load teachers:', error.message)
        response.status(500).json({ error: 'Could not load teachers.' })
    }
})

app.get('/lessons', async (request, response) => {
    try {
        // Return every lesson document from Atlas as JSON for the Vue front end.
        response.json(await lessonsCollection.find({}).toArray())
    } catch (error) {
        console.error('Could not load lessons:', error.message)
        response.status(500).json({ error: 'Could not load lessons.' })
    }
})

// PUT accepts any lesson fields so the front end can persist the new availability.
app.put('/lessons/:id', async (request, response) => {
    const id = Number(request.params.id)
    const updates = request.body || {}
    delete updates._id // MongoDB owns this key; clients may update lesson fields only.
    if (!Number.isInteger(id)) return response.status(400).json({ error: 'Lesson ID must be a number.' })
    if (Object.keys(updates).length === 0) return response.status(400).json({ error: 'Provide at least one lesson field to update.' })
    try {
        // $set lets this route update availability or another supplied lesson field.
        const result = await lessonsCollection.updateOne({ id }, { $set: updates })
        if (result.matchedCount === 0) return response.status(404).json({ error: 'Lesson not found.' })
        const lesson = await lessonsCollection.findOne({ id })
        response.json({ acknowledged: true, lesson })
    } catch (error) {
        console.error('Could not update lesson:', error.message)
        response.status(500).json({ error: 'Could not update lesson.' })
    }
})

app.post('/orders', async (request, response) => {
    const { name, telephone, lessonIds } = request.body || {}
    if (typeof name !== 'string' || typeof telephone !== 'string' || !Array.isArray(lessonIds)) {
        return response.status(400).json({ error: 'Order must include name, telephone, and lessonIds.' })
    }
    if (!/^[A-Za-z ]+$/.test(name.trim())) {
        return response.status(400).json({ error: 'Name must contain letters and spaces only.' })
    }
    if (!/^\d{5,16}$/.test(telephone.trim())) {
        return response.status(400).json({ error: 'Phone number must contain 5 to 16 digits only.' })
    }
    if (lessonIds.length === 0 || lessonIds.some(id => !Number.isInteger(Number(id)))) {
        return response.status(400).json({ error: 'Order must include at least one valid lesson ID.' })
    }

    const normalizedLessonIds = lessonIds.map(Number)
    const requestedLessons = [...new Set(normalizedLessonIds)]

    const order = {
        name: name.trim(),
        telephone: telephone.trim(),
        lessonIds: normalizedLessonIds,
        quantities: normalizedLessonIds.reduce((counts, id) => ({ ...counts, [id]: (counts[id] || 0) + 1 }), {})
    }
    try {
        for (const id of requestedLessons) {
            const lesson = await lessonsCollection.findOne({ id })
            if (!lesson) {
                return response.status(400).json({ error: `Lesson ${id} does not exist.` })
            }
            if (Number(lesson.availability) < order.quantities[id]) {
                return response.status(409).json({ error: `Not enough spaces remain for lesson ${id}. Refresh the lesson list and update your cart.` })
            }
        }
        // Store the submitted order in Atlas so it remains after the server restarts.
        const result = await ordersCollection.insertOne(order)
        console.log('New order saved:', result.insertedId.toString())
        response.status(201).json({ acknowledged: true, message: 'Order received.', orderId: result.insertedId })
    } catch (error) {
        console.error('Could not save order:', error.message)
        response.status(500).json({ error: 'Could not save order.' })
    }
})

// Serve lesson images stored in the backend's images folder.
app.use('/images', express.static(path.join(__dirname, 'server-images')))

// Keep this last so all unknown paths return a clear 404 response.
app.use((request, response) => {
    response.status(404).json({ error: `Not found: ${request.method} ${request.originalUrl}` })
})

async function startServer() {
    try {
        if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing from config.env')
        mongoClient = new MongoClient(process.env.MONGODB_URI)
        await mongoClient.connect()
        const database = mongoClient.db('after_school')
        lessonsCollection = database.collection('lessons')
        ordersCollection = database.collection('orders')
        teachersCollection = database.collection('teachers')
        const existingTeacherCount = await teachersCollection.countDocuments()
        if (existingTeacherCount === 0) {
            const teacherFile = path.join(__dirname, 'data', 'teachers-import.json')
            if (fs.existsSync(teacherFile)) {
                const initialTeachers = JSON.parse(fs.readFileSync(teacherFile, 'utf8'))
                if (initialTeachers.length) {
                    await teachersCollection.insertMany(initialTeachers)
                    console.log(`Loaded ${initialTeachers.length} starter teacher records into the empty teachers collection.`)
                }
            }
        }
        console.log('Connected to the after_school database on Atlas.')
        app.listen(PORT, () => console.log(`Coursework backend listening on port ${PORT}`))
    } catch (error) {
        console.error('Could not connect to MongoDB Atlas:', error.message)
        process.exit(1)
    }
}

// Keep the server executable in production while allowing routes to be tested with in-memory collections.
if (require.main === module) startServer()

function setCollectionsForTests(collections) {
    lessonsCollection = collections.lessons
    ordersCollection = collections.orders
    teachersCollection = collections.teachers
}

module.exports = { app, setCollectionsForTests }
