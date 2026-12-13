# CST3144 After-School Lessons

A full-stack lesson booking coursework project. The Vue 3 front end displays and filters lessons, while an Express API stores lesson, order, teacher, account, and session data in MongoDB Atlas.

## Repositories and live service

- Vue front end: [GitHub repository](https://github.com/amanitenno-ui/CST3144_M00925710_Frontend)
- Live front end: [GitHub Pages](https://amanitenno-ui.github.io/CST3144_M00925710_Frontend/)
- Express backend: [GitHub repository](https://github.com/amanitenno-ui/CST3144_M00925710)
- Lessons API: [Render endpoint](https://cst3144-m00925710.onrender.com/lessons)

## Project structure

- `frontend/` contains the Vue application in `index.html` and catalogue helpers in `catalog.mjs`.
- `backend/` contains the Express server, MongoDB integration, route checks, lesson images, and teacher seed data.
- `postman/` contains the exported API collection and local/Render environments.
- `render.yaml` describes the Render web service.
- `ROUTE-AND-CODE-GUIDE.md` explains the implemented API, the lesson update route, and possible additional routes.
- `mongodb-exports/` contains JSON exports of all five `after_school` collections from MongoDB Atlas.
- `AI-Declaration-CST3144-M00925710.docx` is the record and acknowledgement of GenAI use.

## Run locally

1. In `backend/`, copy `config.env.example` to `config.env` and set `MONGODB_URI` to the Atlas connection string for the `after_school` database.
2. From `backend/`, install dependencies and start the API:

   ```sh
   npm install
   npm start
   ```

3. Serve `frontend/index.html` with a local web server such as VS Code Live Server. On `localhost` or `127.0.0.1`, the page calls `http://localhost:3000`.

Keep `config.env` private. It contains the database credential and must not be committed or included in the submission archive.

## Data and API

The `after_school` database uses `lessons`, `orders`, `teachers`, `users`, and `sessions` collections. The server creates the users email index and session-expiry index at startup. User passwords and bearer session tokens are stored as hashes. Teacher seed records are inserted only when the teachers collection is empty; lessons are managed in Atlas.

Implemented routes:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/lessons` | List lessons. |
| GET | `/teachers` | List teachers. |
| GET | `/search?q=...` | Search lessons. |
| POST | `/register` | Create an account and session. |
| POST | `/login` | Verify an account and create a session. |
| POST | `/logout` | End the bearer-token session. |
| POST | `/orders` | Validate and save an order. |
| PUT | `/lessons/:id` | Update supplied lesson fields, including availability. |

The optional enrollment challenge route, `GET /enrolment/:lessonid`, is not implemented. See `ROUTE-AND-CODE-GUIDE.md` for the route walkthrough and ideas for additional GET, POST, PUT, and DELETE routes.

## Postman

Import `postman/CST3144-After-School.postman_collection.json` and select one of these environments:

- `postman/CST3144-Local.postman_environment.json`
- `postman/CST3144-Render.postman_environment.json`

Set the collection variables `userName`, `userEmail`, `userTelephone`, and `userPassword` before account requests. Login saves a bearer token in the selected environment; use that same environment for logout. Registration, order submission, and lesson updates write to the selected database, so review request bodies before sending them to Render.

## Submission contents

The coursework submission also requires MongoDB collection exports, exported Postman requests, and a ZIP archive smaller than 10 MB. Include the required exports and this project's two code folders. Exclude `node_modules/`, `config.env`, and other secrets from the archive.
