# Architecture — KRIKBUZZ LIVE

## 1. Single-Process Full-Stack Architecture

KRIKBUZZ LIVE runs inside one deployable Node.js process on port `3000`:

- **Express HTTP Server (`server.ts`)**: Handles REST API endpoints, serves Vite middleware in development, and serves `dist/` static files in production.
- **WebSocket Engine (`src/server/ws.ts`)**: Attached directly to the same `http.Server` on path `/ws`.
- **PostgreSQL + Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`)**: Authoritative persistent store connected lazily via structured `SQL_*` parameters.
- **Ball Simulator (`src/server/simulator.ts`)**: Persists every delivery inside a PostgreSQL transaction before broadcasting to WebSocket subscribers.
- **Gemini AI Layer (`src/server/gemini.ts`)**: Server-side `@google/genai` Interactions API (`gemini-helium`, `store: false`) with deterministic verified fallbacks.

## 2. Database Schema & Constraints

Tables in `public`:
- `users` (`uid` unique, `email` unique, `password_hash` nullable for Google Sign-In, `role`: `'fan' | 'admin'`)
- `matches` (`id` primary key, simulator state, status, innings pointer)
- `innings` (unique `(match_id, innings_number)`)
- `players` (unique `(match_id, team, name)`)
- `balls` (unique `(match_id, seq)` — single source of truth for scoreboards)
- `predictions` (unique `(match_id, innings_number, over_number, user_id)`)
- `prediction_results` (`prediction_id` unique — guarantees exactly-once settlement)
- `chat_messages` (approved messages only)
- `moderation_events` (audit trail for blocked and rate-limited chat attempts)

## 3. Monotonic Sequence & Transaction Safety

Every ball generation wraps the entire step inside `db.transaction`:
1. `SELECT * FROM matches WHERE id = $1 FOR UPDATE` serializes concurrent writes for the same match.
2. Computes `nextSeq = COALESCE(MAX(seq), 0) + 1`.
3. Persists the ball with a deterministic fallback commentary line so the broadcast never blocks on AI latency.
4. Locks open predictions when the first delivery of an over is bowled.
5. When an over or innings finishes, settles predictions using `INSERT ... ON CONFLICT DO NOTHING` on `prediction_results.prediction_id`.
6. After transaction commit, broadcasts `{ type: "ball", seq, data }` immediately to WebSocket subscribers.
7. Launches asynchronous Gemini commentary enrichment; on success updates `balls.commentary` and broadcasts `commentary_update`.

## 4. Race-Condition-Free WebSocket Replay

When a client connects to `/ws?matchId=demo&since=N`:
1. Client is registered in `matchRooms[matchId]` with `replaying = true` and `lastSeqSent = N`.
2. Any live ball broadcasts arriving during the DB query are appended to `client.buffer`.
3. PostgreSQL returns all rows where `seq > N ORDER BY seq ASC`.
4. Missed balls are flushed sequentially, advancing `lastSeqSent` and populating `seenBallSeqs`.
5. Buffered live ball messages are sorted ascending, filtered to `seq > lastSeqSent`, deduplicated, and flushed.
6. Client flips to `replaying = false` and receives `replay_complete`.

## 5. Authentication & Security Safeguards

- Passwords hashed with salted `crypto.scryptSync` and verified via `crypto.timingSafeEqual`.
- Custom HMAC-SHA256 bearer tokens held in browser JS memory (never `localStorage`).
- Firebase ID tokens verified server-side via `firebase-admin/auth`.
- `GEMINI_API_KEY` stays strictly server-side.
- All SQL operations use Drizzle parameterized queries.
- Role-based middleware (`requireAuth`, `requireAdmin`) protects mutations and admin routes.
- Chat rate limiter enforces max 5 messages per user per 10 seconds (`429`) before AI moderation (`422`).
- Note on rate limiting: the sliding window map is in-memory per process; for multi-instance horizontal scaling, move counters to Redis.
