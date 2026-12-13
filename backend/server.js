const express = require('express')
const cors = require('cors')
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { MongoClient } = require('mongodb')
require('dotenv').config({ path: path.join(__dirname, 'config.env') })

// Load libraries, then read the private local config.env values into process.env.
// Express handles HTTP; MongoClient talks to Atlas; crypto protects passwords and sessions.

// Create the Express app and keep the database collections available to route handlers.
const app = express()
const PORT = process.env.PORT || 3000
const legacyUsersFile = path.join(__dirname, 'users.json')
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000
let mongoClient
let lessonsCollection
let ordersCollection
let teachersCollection
let usersCollection
let sessionsCollection

// Store only a hash of each bearer token so sessions survive server restarts safely.
async function createSession(user, response) {
    // Return the raw token to the browser once, but store only its SHA-256 hash in MongoDB.
    const token = crypto.randomBytes(32).toString('hex')
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
    await sessionsCollection.insertOne({
        tokenHash,
        userId: user.id,
        expiresAt: new Date(Date.now() + SESSION_DURATION_MS)
    })
    response.json({
        token,
        user: { name: user.name, email: user.email, telephone: user.telephone }
    })
}

// Preserve accounts created by the previous file-backed version when that file exists.
async function migrateLegacyUsers() {
    // Import valid old file-based accounts once; skip duplicates already protected by the unique email index.
    if (!fs.existsSync(legacyUsersFile)) return
    try {
        const legacyUsers = JSON.parse(fs.readFileSync(legacyUsersFile, 'utf8'))
        if (!Array.isArray(legacyUsers)) throw new Error('users.json must contain an array')
        let migrated = 0
        for (const user of legacyUsers) {
            if (!user.id || !user.email || !user.salt || !user.passwordHash) continue
            try {
                await usersCollection.insertOne({
                    id: user.id,
                    name: user.name,
                    email: user.email.trim().toLowerCase(),
                    telephone: user.telephone,
                    salt: user.salt,
                    passwordHash: user.passwordHash
                })
                migrated += 1
            } catch (error) {
                if (error.code !== 11000) throw error
            }
        }
        if (migrated) console.log(`Migrated ${migrated} account(s) from users.json to Atlas.`)
    } catch (error) {
        console.error('Could not migrate users.json:', error.message)
    }
}

async function requireLogin(request, response, next) {
    // Protected routes send Authorization: Bearer <token>; look up its hash and attach the user to req.
    const token = (request.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return response.status(401).json({ error: 'Please log in to continue.' })
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
    try {
        const session = await sessionsCollection.findOne({ tokenHash })
        if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
            if (session) await sessionsCollection.deleteOne({ tokenHash })
            return response.status(401).json({ error: 'Please log in to continue.' })
        }
        request.sessionTokenHash = tokenHash
        request.user = await usersCollection.findOne({ id: session.userId })
        if (!request.user) {
            await sessionsCollection.deleteOne({ tokenHash })
            return response.status(401).json({ error: 'Account not found. Please log in again.' })
        }
        next()
    } catch (error) {
        console.error('Could not load account:', error.message)
        response.status(500).json({ error: 'Could not verify account.' })
    }
}

// MIDDLEWARE runs before routes, in this order: log request, allow cross-origin browser calls, parse JSON.
app.use((request, response, next) => {
    // next() passes control to the next middleware or the matching route.
    console.log(`${new Date().toISOString()} ${request.method} ${request.originalUrl}`)
    next()
})

app.use(cors())
app.use(express.json())

// ACCOUNT ROUTES: POST creates accounts/sessions; validation happens on the server even if the browser validates too.
app.post('/register', async (request, response) => {
    // Destructure fields from the JSON body; reject missing values before using them.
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

    // Normalize email so case or surrounding spaces cannot create separate accounts.
    const normalizedEmail = email.trim().toLowerCase()

    // A unique random salt plus scrypt means the original password is never stored.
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
    try {
        await usersCollection.insertOne(user)
        response.status(201)
        await createSession(user, response)
    } catch (error) {
        if (error.code === 11000) {
            return response.status(409).json({ error: 'An account with this email already exists. Please log in.' })
        }
        console.error('Could not register account:', error.message)
        response.status(500).json({ error: 'Could not create account.' })
    }
})

app.post('/login', async (request, response) => {
    // Find the saved account by normalized email, then compare derived hashes safely.
    const { email, password } = request.body || {}
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        return response.status(400).json({ error: 'Email and password are required.' })
    }

    try {
        const user = await usersCollection.findOne({ email: email.trim().toLowerCase() })
        if (!user) return response.status(401).json({ error: 'Email or password is incorrect.' })
        const submittedHash = crypto.scryptSync(password, user.salt, 64)
        const savedHash = Buffer.from(user.passwordHash, 'hex')
        if (submittedHash.length !== savedHash.length || !crypto.timingSafeEqual(submittedHash, savedHash)) {
            return response.status(401).json({ error: 'Email or password is incorrect.' })
        }
        await createSession(user, response)
    } catch (error) {
        console.error('Could not log in:', error.message)
        response.status(500).json({ error: 'Could not log in.' })
    }
})

app.post('/logout', requireLogin, async (request, response) => {
    // requireLogin runs first; delete only the verified session associated with this bearer token.
    try {
        await sessionsCollection.deleteOne({ tokenHash: request.sessionTokenHash })
        response.json({ message: 'Logged out.' })
    } catch (error) {
        console.error('Could not log out:', error.message)
        response.status(500).json({ error: 'Could not log out.' })
    }
})

// READ ROUTES: GET retrieves data without changing the database.
app.get('/search', async (request, response) => {
    // Normalize accents and case so searches are forgiving; an empty query has no results.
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

app.get('/teachers', async (request, response) => {
    // find({}) means no filter: return every teacher document.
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

// UPDATE ROUTE: PUT /lessons/:id takes the lesson ID from the URL and fields to change from JSON.
// Example: PUT /lessons/1001 with {"availability": 3}. Number() converts the URL text to a numeric ID.
// updateOne finds that document; $set changes only supplied fields and preserves all others.
// matchedCount distinguishes a real update from an ID that does not exist; then findOne returns the saved document.
app.put('/lessons/:id', async (request, response) => {
    // Route parameters arrive as strings, while lesson IDs in Atlas are numbers.
    const id = Number(request.params.id)
    const updates = request.body || {}
    delete updates._id // MongoDB owns this key; clients may update lesson fields only.
    if (!Number.isInteger(id)) return response.status(400).json({ error: 'Lesson ID must be a number.' })
    if (Object.keys(updates).length === 0) return response.status(400).json({ error: 'Provide at least one lesson field to update.' })
    try {
        // Await pauses this handler until MongoDB finishes; $set avoids replacing the whole lesson.
        const result = await lessonsCollection.updateOne({ id }, { $set: updates })
        if (result.matchedCount === 0) return response.status(404).json({ error: 'Lesson not found.' })
        const lesson = await lessonsCollection.findOne({ id })
        response.json({ acknowledged: true, lesson })
    } catch (error) {
        console.error('Could not update lesson:', error.message)
        response.status(500).json({ error: 'Could not update lesson.' })
    }
})

// CREATE ROUTE: POST /orders validates the cart, checks each requested quantity, then saves an order.
// The front end separately sends PUT requests to persist its updated availability values.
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

    // Convert IDs to numbers; retain repeated IDs because each repetition represents one place.
    const normalizedLessonIds = lessonIds.map(Number)
    // Check each distinct lesson once, while quantities below count repeated IDs.
    const requestedLessons = [...new Set(normalizedLessonIds)]

    // reduce() builds a count object such as {"1001": 2} from [1001, 1001].
    const order = {
        name: name.trim(),
        telephone: telephone.trim(),
        lessonIds: normalizedLessonIds,
        quantities: normalizedLessonIds.reduce((counts, id) => ({ ...counts, [id]: (counts[id] || 0) + 1 }), {})
    }
    try {
        // Validate every lesson before inserting, so an invalid/out-of-stock item rejects the order.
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

// Serve static assets at /images; the final middleware returns JSON 404 for every unmatched request.
app.use('/images', express.static(path.join(__dirname, 'server-images')))

app.use((request, response) => {
    response.status(404).json({ error: `Not found: ${request.method} ${request.originalUrl}` })
})

// STARTUP: connect once, set up collection handles/indexes, seed optional teacher data, then listen for requests.
async function startServer() {
    try {
        if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing from config.env')
        mongoClient = new MongoClient(process.env.MONGODB_URI)
        await mongoClient.connect()
        const database = mongoClient.db('after_school')
        lessonsCollection = database.collection('lessons')
        ordersCollection = database.collection('orders')
        teachersCollection = database.collection('teachers')
        usersCollection = database.collection('users')
        sessionsCollection = database.collection('sessions')
        // MongoDB enforces unique account emails and automatically expires old sessions.
        await usersCollection.createIndex({ email: 1 }, { unique: true })
        await sessionsCollection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
        await migrateLegacyUsers()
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

// Start only for `node server.js`; importing app in tests must not connect to Atlas or bind a port.
if (require.main === module) startServer()

// Test helper: inject in-memory collections so automated route checks never write to Atlas.
function setCollectionsForTests(collections) {
    lessonsCollection = collections.lessons
    ordersCollection = collections.orders
    teachersCollection = collections.teachers
    usersCollection = collections.users
    sessionsCollection = collections.sessions
}

module.exports = { app, setCollectionsForTests }
