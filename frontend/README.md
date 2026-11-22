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
| `/student` | SCRUM-14, SCRUM-16 | Placeholder dashboard (Students only) |
| `/admin` | SCRUM-15, SCRUM-16 | Placeholder dashboard (Admins only) |

## Sessions

The token, user and expiry are stored in `localStorage` (`br.session`). Signed-out users are sent to `/login`, and a signed-in user who opens the other role's page is sent to their own dashboard. When the token expires, or any request returns 401, the user is signed out and sees "Your session expired". Signing out in one tab signs out every tab.
