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
| `/student` | SCRUM-14 | Placeholder dashboard |
| `/admin` | SCRUM-15 | Placeholder dashboard |
