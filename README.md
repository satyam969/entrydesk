# Entrydesk

[Open the live application](https://entrydesk-web-production.up.railway.app/) · [Test report](TEST-REPORT.txt)

Entrydesk is a full-stack event ticket booking system. Attendees search upcoming events, book tickets and cancel their own bookings. Administrators manage events and inventory. The React SPA uses Tailwind, HTML5 and CSS. The Express API uses TypeScript and the native MongoDB driver.

## Run locally

1. Install Node.js 24+ and run `npm ci` in the project root.
2. Use a persistent MongoDB Atlas database, or start local MongoDB with `mongod --dbpath <existing-data-directory> --replSet rs0 --bind_ip localhost` and run `rs.initiate()` once in mongosh. Transactions require a replica set.
3. Copy .env.example to .env and enter your database URI including database name, and a random JWT secret. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
4. In separate terminals run `npm run api` and `npm run dev`. Open the Vite URL. The dev server proxies /api to port 3001.
5. Register a user. To create the first administrator, run `node --env-file=.env scripts/promote.mjs your-email@example.com` then sign in again. Use Manage to create future events. Register a separate attendee account to try booking.
6. Run `npm test` for rule tests, and `npm run build` for the production client. With the API running against a dedicated test database, run `node --env-file=.env scripts/verify.mjs` to test real HTTP requests, MongoDB writes and concurrent bookings. This script creates test records. See TEST-REPORT.txt.

## Screenshots

![Upcoming events](screenshots/events.png)

![My bookings](screenshots/bookings.png)

## Interview walkthrough

Follow a two-ticket purchase through the system.

1. **Why this stack?** React manages the booking form and refreshes data after mutations. Express validates incoming JSON with Zod. MongoDB stores users, events and bookings. A single-node replica set is sufficient locally for the multi-document transaction.
2. **Identity and roles.** Registration hashes passwords with bcrypt. Login issues a two-hour signed JWT. Protected routes verify the signature and load the current account from MongoDB. The server checks the admin role independently of the UI. Public registration cannot grant an admin role.
3. **Inventory and price.** In server/index.ts the booking handler reads the event inside a transaction. server/rules.ts checks time, integer quantity and availability. For two ₹450 seats, the stored total is 90,000 paise. Keeping integer paise avoids floating-point arithmetic for totals. Later event price changes leave the booking total intact.
4. **What if two customers buy the last seats?** Both transactions might read the same availability, but both write the same event document. MongoDB detects the write conflict. The driver's withTransaction helper retries transient conflicts and the retried transaction rechecks availability. Seats and booking commit together. scripts/verify.mjs sends simultaneous requests and checks one succeeds and one receives a conflict.
5. **Cancellation.** Look up the booking by ID and authenticated owner. Check confirmed status and current event start time. Mark cancelled and restore inventory in a single transaction. A second request observes the cancelled status. Deletion of an event hides it from new sales while retaining its record for existing bookings.
6. **What did the tests establish?** Open test/booking.test.ts and show invalid counts, the exact start-time boundary, and cancellation eligibility. Then show the HTTP checks and the early red/green commits. The backend also uses a database unique index for event codes, which protects concurrent creates and updates.
7. **Trade-off.** Search uses escaped case-insensitive substring matching and date/price filters. For a much larger event catalogue, add pagination and a search index, guided by real query plans. Only claim features and tests you have personally inspected.

## My AI Usage

I used ChatGPT/Codex to interpret the brief, plan the project, generate the application and tests, troubleshoot MongoDB, and deploy the app on Railway. I chose the Node/Express, React, and MongoDB stack. Codex implemented the booking and cancellation transactions, ran the automated checks, and verified a booking and cancellation against the live API.

AI shortened the path from the requirements to a working demo. One example was the last-seat race: Codex generated a test that sends two competing booking requests. Running that test against a MongoDB replica set gave evidence that exactly one request succeeds. The deployment also needed a separate live check because a successful frontend build alone could not verify the database connection.


## AI session records

Assessment conversation records belong in [prompts/](prompts/).

### Repeat the browser check
With ports 3001 and 5199 free, run `npx playwright install chromium` and then `node scripts/browser-smoke.mjs`. The script starts an isolated MongoDB replica set, the API and Vite, runs the HTTP checks, books and cancels in Chromium, and saves fresh screenshots. The MongoDB and browser downloads require internet on the first run. You can point CHROMIUM_EXECUTABLE to an existing Chromium binary.

