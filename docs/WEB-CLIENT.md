# WASL Web Client

The first responsive Next.js client lives in `apps/web`. It provides email registration/login, a WASL ID display and copy action, direct conversations by WASL ID, conversation history, text sending, and Socket.IO realtime message/typing/read events.

## Configuration
Set `NEXT_PUBLIC_API_URL` to the reachable origin of the NestJS API (for example `https://api.example.com`). It defaults to `http://localhost:4000` for local development. The API must allow the web origin through CORS and expose the Socket.IO `/messaging` namespace.

## Local development
From the repository root:
1. `npm install`
2. Start the API and its PostgreSQL/Redis dependencies using the root README instructions.
3. `npm run dev:web`
4. Open `http://localhost:3000`.

The web client currently uses the existing session token in browser local storage. Production hardening should move sessions to secure, HttpOnly cookies and add CSRF protections before public launch. The UI is an initial functional client, not a claim of production security or full feature completion.
