# Breakout Rooms IBA

Breakout Rooms IBA is a web application for managing breakout room bookings at the Institute of Business Administration, Karachi. Students can check room availability, request a booking, and track its status. Administrators can review requests and manage the rooms available for booking.

This repository contains the Software Engineering project developed by **Team Chemical X**.

## Team

| Name | ERP |
| --- | --- |
| Fahad Azfar | 31659 |
| Musab Bin Majid | 31656 |
| Rija Warsi | 30511 |
| Qadrain Qadir | 30571 |

## Technology stack

| Component | Technology |
| --- | --- |
| Frontend | React, Vite |
| Backend | Node.js, Express |
| Database | PostgreSQL (Supabase) |
| Authentication | JWT, bcrypt, email verification |
| API testing | Postman, Node.js test runner |
| Version control | Git, GitHub |

The project can be developed locally using free tools and a Supabase Free database. No paid hosting service is required for local development.

## Current implementation

The repository contains the working React frontend and Express API for the core student and administrator flows:

- Student registration with IBA email verification, sign-in, role-based routing, and protected API access. Email verification confirms mailbox access and input format; it does not provide IBA SSO or confirm enrollment.
- Searchable room inventory, campus/building and capacity filters, availability calendars, and hourly slot selection.
- Booking requests, review-before-submit, cancellation, status history, and in-app notifications.
- Admin overview, request approval/rejection, room inventory management, closures, and audit history.
- PostgreSQL/Supabase persistence, server-side validation, approval conflict checks, email integration, and automatic booking status maintenance.
- Student Dashboard and Help & Support pages.

The current Supabase database contains 19 active IBA room records. `npm run seed-iba-rooms` adds missing records to a newly initialized database without overwriting existing room settings. `npm run seed-rooms` remains the three-room fixture for automated tests.

Backend unit and API integration tests are in `backend/test/`. Integration tests require `TEST_DATABASE_URL` to point to a disposable database; they truncate project tables and must never use the shared Supabase database. GitHub Actions runs these tests against its own throwaway PostgreSQL service and runs frontend lint/build. The k6 API scenario is in `scripts/k6/booking-api.js`; browser/device checks still require manual execution or a future browser automation setup.

## Directory structure

```text
breakout-rooms-iba/
├── backend/
│   ├── sql/                  # Database schema and sample room data
│   ├── src/
│   │   ├── config/           # Database and environment configuration
│   │   ├── controllers/      # Request handlers
│   │   ├── middleware/       # Authentication middleware
│   │   ├── routes/           # API routes
│   │   ├── services/         # Verification and email services
│   │   └── utils/            # Validation and response helpers
│   ├── test/                 # Unit tests
│   ├── .env.example
│   └── package.json
├── frontend/
├── scripts/
└── README.md
```

## Local setup

### Requirements

- Node.js 20 or later and npm
- Git
- A Supabase project on the Free plan

### Quick start

After completing the setup steps below, run the backend and frontend in separate terminals.

**Terminal 1 — backend**

```bash
cd backend
npm run dev
```

**Terminal 2 — frontend**

```bash
cd frontend
npm run dev
```

Open `http://localhost:5173` in your browser. The frontend sends API requests to the backend on port `5000`.

### Troubleshooting

- **The frontend cannot load data:** Make sure the backend is running, then open `http://localhost:5000/api/v1/health`. A healthy API returns a success response.
- **The API is running but database requests fail:** Check `DATABASE_URL` in `backend/.env`, then run `npm run check:db` from `backend/` to verify the connection.
- **Integration tests fail against the shared database:** Use a disposable database with `TEST_DATABASE_URL`; integration tests clear project tables.

### 1. Install dependencies

From the repository root:

```bash
cd backend
npm install
cp .env.example .env
```

### 2. Create the database

1. Create a PostgreSQL project at [Supabase](https://supabase.com/dashboard) using its Free plan.
2. Open **SQL Editor** and run [`backend/sql/schema.sql`](backend/sql/schema.sql).
3. Verify that the seven tables were created.
4. If sample rooms are needed for development, run [`backend/sql/seed_demo_rooms.sql`](backend/sql/seed_demo_rooms.sql). The records are examples, not confirmed IBA room information.
5. In **Connect**, copy the PostgreSQL **Session pooler** connection string into `DATABASE_URL` in `backend/.env`. Use the complete username, hostname, and port supplied by Supabase. The session pooler supports networks that do not have IPv6 connectivity.

Keep the database password and connection string private. The application connects to PostgreSQL from the Express server, not directly from the browser.

### 3. Configure environment variables

Update `backend/.env` with your database connection string and two different random secrets:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Run the command twice. Use one value for `JWT_SECRET` and the other for `OTP_PEPPER`.

| Variable | Description |
| --- | --- |
| `NODE_ENV` | `development` for local use |
| `PORT` | API port, default `5000` |
| `FRONTEND_URL` | Allowed frontend origin, default `http://localhost:5173` |
| `DATABASE_URL` | PostgreSQL connection string from Supabase |
| `JWT_SECRET` | Secret for signing access tokens |
| `OTP_PEPPER` | Secret used when hashing verification codes |
| `EMAIL_MODE` | `console` for local testing or `smtp` for actual email delivery |
| `SMTP_*`, `MAIL_FROM` | Mail server settings when SMTP is enabled |

`EMAIL_MODE=console` prints verification codes in the backend terminal for local testing. It does not verify ownership of an email account. Real email verification requires a configured SMTP sender; console mode is disabled in production.

### 4. Start the backend

```bash
npm run check:db
npm test
npm run dev
```

The API runs at `http://localhost:5000/api/v1` by default.

Check these endpoints:

```bash
curl http://localhost:5000/api/v1/health
curl http://localhost:5000/api/v1/db-health
```

The first checks whether Express is running. The second checks PostgreSQL connectivity.

### 5. Create an admin account

Admins cannot self-register. Create one from `backend/`:

```bash
ADMIN_NAME="Rooms Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='Str0ngAdminPass' npm run create-admin
```

Running it again with the same email resets that admin's password. It refuses an email that already belongs to a student.

### 6. Start the frontend

See `frontend/README.md`. In short: `cd frontend && npm install && npm run dev`, then open `http://localhost:5173`.

### 7. Add rooms

Admins can add rooms from the Rooms page. To add the current IBA inventory to a newly initialized database, run this once from `backend/`:

```bash
npm run seed-iba-rooms
```

It inserts missing IDs only; it does not overwrite existing capacity, hours, facilities, or status. To load the three synthetic test-plan rooms instead, run:

```bash
npm run seed-rooms
```

The server also runs a job every 15 minutes that rejects Pending requests whose start time has passed and marks finished Approved bookings Completed. Set `BOOKING_JOBS=off` to disable it.

### Database migrations

If your database was created before a migration was added, run the files in `backend/sql/migrations/` in order (Supabase: SQL Editor). Each one is safe to run twice.

## Available API endpoints

All endpoints use the `/api/v1` prefix.

| Method | Endpoint | Description | Authentication |
| --- | --- | --- | --- |
| GET | `/health` | Server health check | No |
| GET | `/db-health` | Database health check | No |
| POST | `/register` | Register a student account | No |
| POST | `/verify-email` | Verify a six-digit code | No |
| POST | `/resend-verification` | Request a new verification code | No |
| POST | `/login` | Sign in and receive a JWT | No |
| GET | `/me` | Get current user information | Bearer token |
| GET | `/rooms` | List rooms (students: Active only) | Bearer token |
| GET | `/rooms/{roomId}` | Room details | Bearer token |
| GET | `/rooms/{roomId}/availability?date=` | Hourly slots for a date | Bearer token |
| POST | `/bookings` | Request a booking (Pending) | Student |
| GET | `/bookings` | List own bookings (admins: all) | Bearer token |
| GET | `/bookings/{bookingId}` | One booking | Owner or Admin |
| GET | `/bookings/{bookingId}/history` | Booking status history | Owner or Admin |
| PUT | `/bookings/{bookingId}/cancel` | Cancel (students: 1-hour cutoff; admins: reason required) | Owner or Admin |
| PUT | `/bookings/{bookingId}/approve` | Approve after rechecking every rule | Admin |
| PUT | `/bookings/{bookingId}/reject` | Reject, optional reason | Admin |
| POST | `/rooms` | Add a room | Admin |
| PUT | `/rooms/{roomId}` | Edit name, location, capacity; `status: Active` reactivates | Admin |
| PUT | `/rooms/{roomId}/deactivate` | Hide a room from students (bookings kept) | Admin |
| PUT | `/rooms/{roomId}/availability` | Set hours and the full list of future closures | Admin |
| GET | `/rooms/{roomId}/changes` | Who changed the room, what and when | Admin |
| GET | `/notifications` | Own notifications, newest first (`unreadOnly`) | Bearer token |
| PUT | `/notifications/{notificationId}/read` | Mark one read | Owner |

Student registration requires an `@khi.iba.edu.pk` email address and a five-digit ERP. Verification codes expire after 15 minutes. Access tokens expire after one hour. Email verification checks mailbox access; it is not official IBA single sign-on or enrollment verification.

## Development commands

Run these from `backend/`:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the backend with file watching |
| `npm start` | Start the backend normally |
| `npm test` | Run unit tests; integration tests also run when `TEST_DATABASE_URL` is set |
| `npm run check:db` | Check the database connection |
| `npm run create-admin` | Create an admin, or reset an admin's password |
| `npm run seed-rooms` | Add or reset Breakout Rooms 1-3 from the test plan |
| `npm run seed-iba-rooms` | Add missing records from the current 19-room inventory without overwriting existing rooms |
| `npm run jobs:run` | Expire stale Pending requests and complete finished bookings once |

`TEST_DATABASE_URL` must point to a throwaway database loaded with `sql/schema.sql`. The integration tests empty the tables, so never point it at Supabase.

## Git workflow

- `main`: stable, reviewed code.
- `develop`: integration branch for ongoing work.
- `feature/*`: individual features and fixes.

Create the development branch after the first commit and push it to GitHub:

```bash
git switch -c develop
git push -u origin develop
```

For new work, branch from `develop` and submit a pull request when it is ready to merge. Add team members under **Repository Settings > Collaborators**.

Before pushing, check `git status` to ensure `.env`, credentials, and `node_modules` are not staged. The repository only includes `.env.example` as a template.

## Database and security notes

- Passwords are stored as bcrypt hashes.
- JWTs are verified on protected routes, and user roles are read from the database.
- Supabase Row Level Security is enabled on the project tables without public access policies.
- PostgreSQL prevents overlapping approved bookings for the same room and time range.
- Booking approval rechecks availability in the API; the database also prevents overlapping Approved bookings.
- Test accounts and sample rooms should be used during development. Official room details and booking policies require confirmation from IBA.

## Verification status

Run API integration tests only against a disposable PostgreSQL database configured through `TEST_DATABASE_URL`. They truncate project tables. Planned browser checks should cover student and admin journeys at phone, tablet, and laptop widths. Run performance and concurrency checks against staging, never against the shared production database. The existing test suite covers backend unit and API behavior; browser and load testing remain open tasks.

To run the k6 load scenario against an isolated staging environment, set `API_BASE_URL` and a dedicated `STUDENT_TOKEN`, then run `k6 run scripts/k6/booking-api.js`. It ramps to 50 virtual users and checks 95th-percentile list-read latency under two seconds. Booking writes are disabled by default; to include writes, set `ENABLE_BOOKING_WRITES=true` and `ROOM_ID`, and configure staging `RATE_LIMIT_PER_MINUTE` above 200 so the test measures the API rather than the normal per-user throttle. Use only a disposable staging database. Write latency target is three seconds. Clean up generated pending test requests after the run. Never use the shared production database for this test.

## Deployment

The live setup is free: Supabase (database), Vercel (API and frontend as two projects from this repo) and Brevo (email).

| Part | Host | Settings |
| --- | --- | --- |
| Database | Supabase | Use the **Transaction pooler** connection string (port 6543) for the API on Vercel. |
| API | Vercel project, root directory `backend` | `backend/api/index.js` serves the Express app; `backend/vercel.json` routes every path to it and runs a daily cron. |
| Frontend | Vercel project, root directory `frontend` | `VITE_API_URL=https://<api-project>.vercel.app/api/v1`. `frontend/vercel.json` sends every route to the app. |
| Email | Brevo HTTPS API | `EMAIL_MODE=brevo`, `BREVO_API_KEY`, and a `MAIL_FROM` sender verified in Brevo. Many free hosts block SMTP ports. |

API environment variables on Vercel: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` and `OTP_PEPPER` (two different random strings of 32+ characters), `FRONTEND_URL` (the frontend URL, no trailing slash), `EMAIL_MODE=brevo`, `BREVO_API_KEY`, `MAIL_FROM`, `TRUST_PROXY=1`, `BOOKING_JOBS=on-request`, `DB_POOL_MAX=3`, `CRON_SECRET` (random string).

The API refuses to start in production without a real email mode and `FRONTEND_URL`. On Vercel the booking expiry job runs from incoming requests (at most every 5 minutes) plus a daily cron; approval always rechecks the start time, so a request whose time has passed can never be approved. The daily cron also keeps Supabase's free project from pausing.

`render.yaml` is kept for hosting the API on Render instead (a paid Render instance can also use SMTP).
