# REST routes and code reading guide

Use this as a quick reference during the code walkthrough. The routes under **Implemented now** exist in `backend/server.js`. The routes under **Possible additions** are examples to discuss; they are not implemented.

## Routes implemented now

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/lessons` | Return all lessons from MongoDB as JSON. |
| GET | `/teachers` | Return all teacher records. |
| GET | `/search?q=math` | Return lessons whose searchable fields contain the query. |
| POST | `/register` | Validate details, store a salted password hash, and create a session. |
| POST | `/login` | Verify stored account credentials and create a session. |
| POST | `/logout` | Delete the authenticated session. Requires a bearer token. |
| POST | `/orders` | Validate the submitted cart and save an order document. |
| PUT | `/lessons/:id` | Update supplied fields on the lesson identified by `id`. |

There is no implemented DELETE route. The coursework enrollment challenge route `GET /enrolment/:lessonid` is also not implemented.

## Explaining `PUT /lessons/:id`

Example request:

```http
PUT /lessons/1001
Content-Type: application/json
```

```json
{
  "availability": 3
}
```

1. `:id` is a route parameter. Express exposes it as the string `request.params.id`.
2. `Number(...)` converts it to a number because lesson IDs in MongoDB are numeric.
3. The JSON body becomes `request.body` after the `express.json()` middleware runs.
4. The server removes `_id` so a client cannot try to change MongoDB's own document key.
5. `updateOne({ id }, { $set: updates })` finds the lesson with that ID and changes only the submitted fields. Other lesson fields remain as they were.
6. `matchedCount === 0` means no lesson had that ID, so the route returns `404`.
7. If a lesson matched, the route reads it back and returns the updated document.

In this implementation the route is named `PUT`, while `$set` applies only the supplied fields. That behaves like a partial update; a strictly replacement-style `PUT` would normally replace the complete representation. For the coursework demonstration, explain exactly what this code does and send `availability` as a JSON number, for example `3` rather than the string `"3"`.

## Possible additional routes to suggest

These examples are useful if asked for a route using each HTTP method. Explain the purpose, input, and checks you would add; do not imply these routes already exist.

### Possible GET: retrieve one lesson

```http
GET /lessons/1001
```

Return one lesson document. Validate that the ID is numeric, return `404` if it is not found, and use it for a lesson detail page.

### Possible POST: create a lesson

```http
POST /lessons
Content-Type: application/json
```

```json
{
  "id": 1011,
  "subject": "Chemistry",
  "location": "Hendon",
  "price": 24,
  "availability": 5
}
```

Create and save a new lesson, returning `201 Created`. Validate required fields and unique ID, and require an administrator session so an ordinary visitor cannot add catalogue entries.

### Possible PUT: update one lesson by ID

```http
PUT /lessons/1001
Content-Type: application/json
```

```json
{
  "availability": 3
}
```

This is already implemented. The URL selects the document; the body carries the new field value. A good explanation is: “The ID is how the API finds which lesson to update; `$set` changes the submitted availability and preserves the rest of that lesson.” Mention that the current route accepts any supplied lesson fields and has no admin authorization, which would need tightening for a public production service.

### Possible DELETE: cancel or remove an order

```http
DELETE /orders/ORDER_ID
```

Cancel an order by ID, return `404` if it does not exist, and return `204 No Content` after success. In a real booking system, check that the logged-in customer owns the order (or is an admin) and restore the relevant lesson spaces. A safer business design may mark it cancelled rather than permanently erase its history.

## Browser loop and availability update

Vue's `v-for="lesson in sortedLessons"` loops over the already searched, filtered and sorted array to render one card per lesson. The cart stores repeated lesson IDs, so two copies of ID `1001` mean two places. Checkout sends those IDs to `POST /orders`; the server validates and saves the order. After a successful response, the browser sends one `PUT /lessons/:id` for each distinct lesson to persist the locally reduced availability. The order write and availability updates are separate requests, so the confirmation can succeed even if a later availability update fails; the page then shows a warning.

## Reading JavaScript keywords at a glance

- `const` declares a name that will not be reassigned; it does not make an object immutable.
- `let` declares a variable that may be reassigned, such as a counter or an error flag.
- `if` chooses a branch when a condition is true; `return` can stop the handler early.
- `async` marks a function that can wait for asynchronous work; `await` waits for a Promise such as a database call or `fetch()`.
- `for...of` visits each item in an iterable in sequence; `map()` transforms items; `filter()` keeps matching items; `reduce()` accumulates values such as quantities or totals.
- `try/catch/finally` handles failures and guarantees cleanup such as clearing a loading state.
- `request`/`req` contains incoming parameters, query values, headers and body; `response`/`res` sends the status and response data.

## Files that cannot contain ordinary comments

`package.json`, `package-lock.json`, and the Postman JSON exports are strict JSON, which does not support JavaScript-style comments. Their purpose is documented in `README.md` and this guide. Do not insert `//` or `/* */` into them; that would make the JSON invalid.
