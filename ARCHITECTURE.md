# Architecture — Krikbuzz Live

Krikbuzz Live is a single-origin TypeScript web application where Express serves the API, WebSocket endpoint (`/ws`), and built React client (`client/dist`) from one deployable container.

## High-Level Flow

```mermaid
flowchart LR
  Sim["MatchSimulator (2.5s tick)"] -->|"1. persist first"| Mongo["MongoDB Atlas"]
  Sim -->|"2. publish ball"| Bus["Event Bus (local / Redis pub/sub)"]
  Sim -->|"3. enqueue async"| Comm["CommentaryQueue (LLM + template)"]
  Comm -->|"type: commentary"| Bus
  Bus --> WsHub["WsHub (/ws?matchId=&since=)"]
  Client["React + Vite + PWA Client"] <-->|"REST /api/*"| Express["Express API"]
  Client <-->|"WS /ws"| WsHub
  Express --> Mongo
  Express --> LLM["LLM Interface (Gemini / Groq)"]
```

## Folders
- **`/shared`** — Shared TypeScript types and match constants (`FIRST_OVER = 1`, `MAX_OVERS = 20`, `DEMO_RETENTION_HOURS = 48`).
- **`/server`** — Express API, `ws` fan-out hub, MongoDB indexes & seed, auth, simulator, predictions, chat, commentary, Ask the Match, summary, Redis pub/sub bus, unit/contract tests, and 50-client load script.
- **`/client`** — React + Vite + Tailwind v4 UI following the "Ground Scoreboard" direction, inline SVG Ground View, dual resizable split panes, and service worker for offline scorecard fallback.
- **`/docs`** — Interview walkthrough notes (`docs/walkthrough.md`).

## Core Subsystems

### 1. Auth & Roles (`server/src/auth.ts`)
- Passwords hashed with `bcryptjs`; signup always assigns role `fan`.
- One `admin` user seeded from env vars (`ADMIN_EMAIL`, `ADMIN_PASSWORD`).
- HS256 JWT Bearer auth checked via `requireAuth` and `requireRole('admin')`.
- Login rate limiter counts **only failed attempts** (`skipSuccessfulRequests: true`).

### 2. Data Model & Retention (`server/src/db.ts`, `server/src/seed.ts`)
- **`users`**: unique index on `email`.
- **`matches`**: stores match metadata (`title`, `venue`, `toss`, `teamDetails` with fictional squads, `cycle`, `currentInnings`, monotonic `lastSeq`).
- **`balls`**: unique index on `(matchId, seq)`, query index on `(matchId, cycle, innings, over)`, and a 48-hour TTL partial index on `createdAtDate` for `demo`. `matches.lastSeq` never resets across cycles so `seq` is never reused.
- **`predictions`**: unique index on `(userId, matchId, cycle, innings, over)`.
- **`chatMessages`**: index on `(matchId, createdAt)`.

### 3. Simulator & Scorecard (`server/src/simulator.ts`, `server/src/scorecard.ts`)
- Seedable Mulberry32 PRNG emits a realistic delivery every 2.5 s (dots, 1–3, 4, 6, wide, no-ball, wicket) plus a deterministic `shotAngleDeg` (0–359°) stored on each ball.
- Reads batting and bowling squads directly from MongoDB (`match.teamDetails`).
- `POST /api/matches/demo/simulate` refuses `action: "stop"` so `demo` stays live.
- One pure function `deriveScorecard()` computes runs, wickets, overs (`12.3` format), run rate, batters, and bowlers from balls (wides and no-balls add runs without counting as legal balls).

### 4. Reliable WebSocket Delivery (`server/src/ws.ts`, `client/src/hooks/useMatchSocket.ts`)
- **Persist first, broadcast second**.
- On WS connect:
  1. Subscribe to the match room immediately and buffer incoming live balls.
  2. Query MongoDB for retained balls with `seq > since` and send them in order.
  3. Sort and flush the buffer, skipping any `seq <= lastSentSeq` so no duplicates occur.
- 30 s ping/pong heartbeat terminates dead sockets; slow clients exceeding `1 MB` `bufferedAmount` are dropped.
- Client tracks `lastSeq`, ignores duplicates, fetches `GET /api/matches/:id/balls?since=<seq>` on gaps, and reconnects with exponential backoff + jitter.

### 5. Predictions & Leaderboard (`server/src/predictions.ts`)
- 1-indexed overs (`FIRST_OVER = 1`).
- Fans predict over `O + 1` while over `O` is in play. During over 20 of innings 1, innings 2 over 1 opens (same cycle); during over 20 of innings 2, innings 1 over 1 of `cycle + 1` opens.
- Lock is re-checked in MongoDB at write time.
- Scoring runs on over end (extras included): 10 pts exact bucket, 3 pts adjacent, 0 otherwise. Conditional update (`scoredAt: { $exists: false }`) makes scoring idempotent.
- Leaderboard aggregates total points per match **across all cycles**.

### 6. Fan Chat & Moderation (`server/src/chat.ts`)
- Sliding-window rate limiter: 5 messages per 10 seconds per user (`429` with `Retry-After`).
- Normalized local blocklist (English + Hindi/Hinglish) plus LLM moderation with a 1.5 s timeout. Blocked messages return `422` and are never stored or broadcast; if the LLM is unavailable, the local filter still applies.

### 7. AI Guardrails (`server/src/llm/index.ts`, `server/src/commentary.ts`, `server/src/ask.ts`)
- Single `LlmClient` interface supporting Gemini and Groq via env vars (`LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`).
- **Commentary**: runs in a background queue using only that single ball's fields; broadcasts as `type: "commentary"` linked by `seq`; falls back to a deterministic template on timeout/error.
- **Ask the Match**: LLM only classifies the question into one of 8 fixed queries (or `unknown`). The server runs the query deterministically, builds a `FactResult`, and lets the LLM only rephrase those facts. `isFactChecked()` rejects any answer containing a number or match-roster player name absent from the facts and returns the template answer instead.

### 8. Scaling & Offline Support (`server/src/redisBus.ts`, `client/public/sw.js`)
- Setting `REDIS_URL` enables a zero-dependency RESP2 pub/sub bus so multiple instances fan out live events while only one instance runs the simulator (`RUN_SIMULATOR=false` on replicas).
- Service worker caches immutable `/assets/*` cache-first and uses network-first with cache fallback for HTML navigations and `/api/matches*` (offline scorecard).

## What Breaks First at 100,000 Fans
1. **Single-process WS broadcast & memory** — serialize once per ball and scale out with Redis pub/sub behind a load balancer.
2. **Reconnect replay storms on MongoDB** — serve recent balls (last ~250–500) from Redis/RAM cache instead of hitting MongoDB for every reconnect.
3. **Process-local chat rate limiter** — move the sliding window to Redis (`ZSET` / Lua).
4. **On-the-fly leaderboard & ball-log scans** — maintain a materialized leaderboard updated atomically on over scoring and cache scorecard snapshots per `(matchId, seq)`.
