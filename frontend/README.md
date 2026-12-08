# Frontend

React (Vite) client for Breakout Rooms IBA. It calls the Express API at `/api/v1`.

## Run locally

Start the backend first (`cd backend && npm run dev`, port 5000), then:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server proxies `/api` to `http://localhost:5000`, so no CORS setup is needed locally. For a deployed build, set `VITE_API_URL` to the backend's `/api/v1` URL.

## Screens

| Route | Story | Status |
| --- | --- | --- |
| `/register` | SCRUM-11 | Done |
| `/verify` | SCRUM-12, SCRUM-13 | Done |
| `/login` | SCRUM-14 | Done |
| `/student` | SCRUM-14 | Redirects to `/rooms` |
| `/rooms` | SCRUM-17 | Room list with location, seats and sort filters |
| `/rooms/:roomId` | SCRUM-18, SCRUM-19, SCRUM-20 | Room details, 15-day availability, booking request form |
| `/bookings` | SCRUM-21, SCRUM-22 | My bookings (admins: all bookings) with status tabs and cancellation |
| `/bookings/:bookingId` | SCRUM-25 | Booking details with full history; admins approve/reject here too |
| `/notifications` | SCRUM-24 | Students' notifications with unread filter and mark as read |
| `/rooms/new` | SCRUM-31 | Admin: add a room |
| `/admin` | SCRUM-27, SCRUM-28, SCRUM-29 | Admin pending queue with approve and reject |

## Sessions

The token, user and expiry are stored in `localStorage` (`br.session`). Signed-out users are sent to `/login`, and a signed-in user who opens the other role's page is sent to their own dashboard. When the token expires, or any request returns 401, the user is signed out and sees "Your session expired". Signing out in one tab signs out every tab.
