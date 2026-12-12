# CST3144 After-School Lessons

Full-stack coursework project with a Vue front end and an Express/Node.js API.

## Project folders

- `frontend/` — Vue app (`index.html`).
- `backend/` — Express server, native MongoDB driver, and one custom SVG image for each lesson. `backend/data/lesson-image-map.json` records each lesson's image path and alt text; `lesson-default.svg` is the shared load-error fallback.
- `render.yaml` — Render service definition for the Express app (`backend/` is its root).
- `AI-USE-RECORD.md` — record of AI assistance for the submission.

## Run locally

1. In `backend/`, copy `config.env.example` to `config.env` and set `MONGODB_URI` to the Atlas connection string for the `after_school` database. Never commit `config.env`.
2. From `backend/`, run `npm install`, then `npm start`.
3. Serve `frontend/index.html` with Live Server. On localhost it calls `http://localhost:3000`; when hosted, it calls the Render API at `https://cst3144-m00925710.onrender.com`.
4. To run the backend route checks without writing to Atlas, use `cd backend && npm test`.

The Atlas database should contain `lessons`, `orders`, and `teachers` collections. The backend creates a `users` collection and a unique email index automatically. New account records are stored there with salted password hashes. Bearer sessions are stored as hashes in a `sessions` collection and expire after 30 days. On startup, the backend inserts the supplied teacher records only if `teachers` is empty.

## Postman

Import `postman/CST3144-After-School.postman_collection.json` and either `CST3144-Local.postman_environment.json` or `CST3144-Render.postman_environment.json`. Select the matching environment to set `baseUrl`; the collection includes GET requests, account registration/login/logout, order submission, and lesson availability updates. Set the `userName`, `userEmail`, `userTelephone`, and `userPassword` collection variables before using the account requests. Send login and logout using the same selected environment; the login test saves its token to that environment's `authToken`. Registration and order submission write persistent records to Atlas, while `PUT /lessons/:id` changes lesson data. Review the request descriptions before sending writes.

## Submission links

- Vue repository: https://github.com/amanitenno-ui/CST3144_M00925710_Frontend
- Vue app on GitHub Pages: https://amanitenno-ui.github.io/CST3144_M00925710_Frontend/
- Express repository: https://github.com/amanitenno-ui/CST3144_M00925710
- Render lessons endpoint: https://cst3144-m00925710.onrender.com/lessons

The coursework brief also requires exported MongoDB collections, exported Postman requests, and a ZIP under 10 MB. Do not include `node_modules/` or `config.env` in the ZIP.
