# KRIKBUZZ LIVE

**Every Ball. Every Moment. Live.**

A full-stack real-time cricket broadcasting platform built with React 19, TypeScript, Tailwind CSS v4, Express, WebSockets (`ws`), PostgreSQL (Cloud SQL) with Drizzle ORM, Firebase Authentication, and server-side Gemini AI (`@google/genai` Interactions API).

> **Note on ORM:** Cloud SQL in AI Studio uses **PostgreSQL with Drizzle ORM** (`drizzle-orm` + `drizzle-kit`) for schema management, migrations, constraints, and transactions.

## Features

- **Always-Live Demo Match (`demo`)** — Server-authoritative ball simulator generates a delivery every 3 seconds, persists every ball inside a PostgreSQL transaction with row-level locking (`FOR UPDATE`), and assigns strictly increasing sequence numbers.
- **Race-Free WebSocket Replay Engine (`/ws?matchId=demo&since=123`)** — Buffers live deliveries while replaying missed balls from PostgreSQL in ascending `seq` order, deduplicates on both server and client, and maintains heartbeats.
- **Authoritative Scoreboard** — Runs, wickets, overs, legal balls, run rate, batting stats, bowling stats, extras breakdown, and fall of wickets calculated strictly from stored deliveries.
- **Next-Over Predictions & Leaderboard** — Predict `0-5`, `6-10`, or `11+` runs per over. Enforces one prediction per user per innings per over, locks automatically at over start, settles exactly once (`10` exact / `3` adjacent / `0` miss), and updates the live leaderboard.
- **Moderated Real-Time Fan Chat** — Sliding window rate limit (max 5 messages per user per 10 seconds → HTTP `429`), rule + Gemini AI moderation (blocked messages → HTTP `422`, never published, logged to admin console).
- **Grounded Gemini AI**
  - Async non-blocking ball-by-ball commentary using verified delivery JSON only (with deterministic fallback).
  - **Ask the Match AI** backed by database-computed statistics, showing verified source facts and refusing out-of-scope questions.
- **Admin Console** — Protected simulator controls (Start / Stop / Step / Reset / Interval), match creation, active WebSocket connection monitoring, ball history, and chat moderation logs.

## Environment Variables

Copy `.env.example` to `.env` for local development (never commit `.env`):

| Variable | Description |
| --- | --- |
| `GEMINI_API_KEY` | Server-side Gemini API key (never exposed to browser). |
| `SQL_HOST` | PostgreSQL Unix socket directory or host. |
| `SQL_USER` | Application PostgreSQL user (read/write). |
| `SQL_PASSWORD` | Application PostgreSQL password. |
| `SQL_DB_NAME` | PostgreSQL database name. |
| `SQL_ADMIN_USER` | Admin user for schema push (`drizzle-kit push`). |
| `SQL_ADMIN_PASSWORD` | Admin password for schema push. |
| `SESSION_SECRET` | Optional HMAC signing key for custom auth tokens (random in-memory fallback if unset). |
| `ADMIN_PASSCODE` | Optional server-side passcode gating admin bootstrap/promotion. |

## Local Setup

```bash
npm install
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
npm run dev
```

For production:

```bash
npm run build
npm start
```

The Express HTTP server and WebSocket server both listen on port `3000`.

## REST API Contract

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{"status":"ok"}`. |
| `POST` | `/api/auth/signup` | Public | Register a new fan account (`email`, `password`, `displayName`). |
| `POST` | `/api/auth/login` | Public | Sign in with email and password; returns HMAC bearer token. |
| `POST` | `/api/auth/logout` | Public | Clears client session. |
| `GET` | `/api/auth/me` | User | Verifies current bearer session and returns profile + role. |
| `POST` | `/api/auth/firebase-sync` | Firebase | Verifies Firebase ID token and upserts user in PostgreSQL. |
| `GET` | `/api/matches` | Public | Lists all matches with live score summaries. |
| `GET` | `/api/matches/:id` | Public | Returns match detail, full computed scoreboard, recent balls, and prediction window. |
| `GET` | `/api/matches/:id/balls?since=123` | Public | Returns deliveries with `seq > since` in ascending order. |
| `POST` | `/api/matches/:id/predictions` | User | Places a next-over prediction (`0-5`, `6-10`, `11+`). |
| `GET` | `/api/matches/:id/predictions/me` | User | Lists the authenticated user's predictions and settled results. |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked prediction leaderboard for the match. |
| `GET` | `/api/matches/:id/chat` | Public | Recent approved chat messages. |
| `POST` | `/api/matches/:id/chat` | User | Sends a chat message (`429` rate limit, `422` moderation block). |
| `POST` | `/api/matches/:id/ask` | Public | Grounded Ask the Match AI endpoint with verified facts. |
| `POST` | `/api/matches/:id/simulate` | Admin | Controls ball simulator (`step`, `start`, `stop`, `reset`, `set_interval`). |
| `POST` | `/api/admin/matches` | Admin | Creates a new match and seeds team rosters. |
| `PATCH` | `/api/admin/matches/:id` | Admin | Updates match metadata or simulator state. |
| `GET` | `/api/admin/monitoring` | Admin | Returns active WS connections, simulator states, and moderation logs. |

## WebSocket Protocol

Endpoint: `ws://<host>/ws?matchId=demo&since=123`

Every persisted delivery is broadcast as:

```json
{
  "type": "ball",
  "seq": 124,
  "data": {
    "id": 124,
    "matchId": "demo",
    "inningsNumber": 1,
    "seq": 124,
    "overNumber": 20,
    "ballInOver": 4,
    "legalBall": true,
    "eventLabel": "4",
    "commentary": "..."
  }
}
```

Additional server event types: `commentary_update`, `chat_message`, `prediction_settled`, `match_state`, `replay_complete`, `pong`.
Client heartbeat: send `{"type":"ping"}` to receive `{"type":"pong"}`.
