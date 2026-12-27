# Krikbuzz Live

A real-time cricket match centre designed like a painted ground scoreboard — built for outdoor readability on a phone in sunlight, with reliable WebSocket delivery, over predictions, moderated fan chat, background ball commentary, and fact-checked match Q&A.

## Architecture

```mermaid
flowchart LR
  Sim["MatchSimulator (2.5s tick)"] -->|"1. persist first"| Mongo["MongoDB (balls, matches, predictions, chat, users)"]
  Sim -->|"2. broadcast"| WsHub["WsHub (/ws?matchId=&since=)"]
  Sim -->|"3. async queue"| Comm["CommentaryQueue (LLM + template fallback)"]
  Comm -->|"type: commentary"| WsHub
  Client["React + Vite Client"] <-->|"REST /api/*"| Express["Express (single origin)"]
  Client <-->|"WS /ws"| WsHub
  Express --> Mongo
  Express --> LLM["LLM Interface (Gemini / Groq)"]
```

## Folder Structure
- `/shared` — Shared TypeScript types and match constants (`FIRST_OVER = 1`, `MAX_OVERS = 20`, `DEMO_RETENTION_HOURS = 48`).
- `/server` — Express API, `ws` hub, MongoDB indexes/seed, auth, simulator, predictions, chat moderation, commentary queue, Ask the match.
- `/client` — React + Vite + Tailwind v4 UI following Direction A ("Ground Scoreboard").
- `/docs` — Walkthrough notes defending the core design decisions.

## Setup

1. Copy `.env.example` to `.env` and set `MONGODB_URI`, `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` (plus optional `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Build all workspaces:
   ```bash
   npm run build
   ```
4. Seed admin user and `demo` match:
   ```bash
   npm run seed
   ```
5. Start the single-origin server:
   ```bash
   npm start --workspace=server
   ```

## Environment Variables
Copy `.env.example` to `.env` before running locally.

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP/WS port | `4000` |
| `NODE_ENV` | `development` / `production` | `development` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/krikbuzz_live` |
| `JWT_SECRET` | HS256 signing secret | required in prod |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | Seeded admin account | see `.env.example` |
| `LLM_PROVIDER` | `gemini` or `groq` | `gemini` |
| `LLM_API_KEY` | Optional LLM API key (falls back to templates/local rules if empty) | empty |
| `LLM_MODEL` | Model name | `gemini-2.5-flash` |
| `REDIS_URL` | Optional Redis URL for multi-instance pub/sub | empty |
| `RUN_SIMULATOR` | Set `false` on replica instances | `true` |

## Test Logins
- **Fan account**: Sign up directly in the UI (**Create fan account**) or via `POST /api/auth/signup { email, password, name }`. Signup always assigns the `fan` role.
- **Admin account**: Seeded automatically by `npm run seed` (and on server startup) from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` (default example in `.env.example`: `admin@krikbuzz.live` / set your own password in Render).

## Feature Status
| Feature | Status | Notes |
|---|---|---|
| Auth & roles (`signup`, `login`, admin middleware, failed-only rate limit) | Done | `bcryptjs`, HS256 JWT Bearer auth |
| Live feed, monotonic `seq`, `cycle`, 48h demo TTL | Done | Pure `deriveScorecard()`, fictional DB-backed squads |
| WebSocket fan-out, buffer+replay+flush, dedup, gap-fetch, ping/pong | Done | Verified with 50-client load test (`0` missed, `p95 15.06 ms`) |
| Compact match centre header, SVG badges, Teams tab, avatars | Done | Fictional `Deccan Hawks` vs `Malabar Waves` |
| Animated top-down SVG Ground View | Done | Stored `shotAngleDeg`, `< 1.5s`, reduced-motion safe |
| Resizable dual dividers + collapsible right strip | Done | Min `280px`, max `40%`, feed `>= 360px`, persisted |
| Predictions & cross-cycle leaderboard | Done | Server-side over lock, over 20 boundary, idempotent 10/3/0 scoring |
| Fan chat, sliding-window rate limit (5/10s), moderation | Done | EN/Hinglish local blocklist + LLM moderation (`422` / `429`) |
| Background AI commentary queue | Done | Linked by `seq`, single-ball input, template fallback |
| Ask the Match Q&A with fact-check guard | Done | 8 fixed queries, server-side math, rejects hallucinated numbers/names |
| Redis pub/sub bus & single-simulator flag | Done | Zero-dependency RESP2 bus (`REDIS_URL`, `RUN_SIMULATOR=false`) |
| Innings summary (3 highlights) | Done | `GET /api/matches/:id/summary` |
| Installable PWA + offline scorecard | Done | `manifest.webmanifest` + network-first navigation `sw.js` |

## AI Usage Log
- **In-app LLM usage** (`server/src/llm/index.ts`, Gemini / Groq via env vars):
  - **Chat moderation** (`server/src/chat.ts`): 1.5s timeout classification (`ALLOW`/`BLOCK`); local EN/Hinglish blocklist always runs first and acts as fallback.
  - **Ball commentary** (`server/src/commentary.ts`): background queue generating one sentence strictly from that single ball's JSON fields; deterministic template fallback on timeout/error.
  - **Ask the Match** (`server/src/ask.ts`): maps a question to 1 of 8 fixed intents (or `unknown`) and optionally rephrases server-computed facts; `isFactChecked()` rejects any output containing a number or player name not in the facts.
- **Development assistance**: Used an AI coding assistant (Antigravity) during planning, scaffolding, unit/contract testing, and documentation review. Every endpoint, test, and load-test result was run and verified in this workspace.

See also [ARCHITECTURE.md](./ARCHITECTURE.md) and [docs/walkthrough.md](./docs/walkthrough.md).

## Testing & Load Test
```bash
npm test
npx tsx server/scripts/load-test.ts
```

## Key Decisions
- **48-hour demo retention**: At 1 ball every 2.5s (~34,560 balls/day), a partial TTL index removes `demo` ball docs older than 48 hours (`createdAtDate`), while `matches.lastSeq` never resets or reuses `seq`. The live screen loads only the most recent 250 balls; `GET /api/matches/:id/balls?since=` returns every retained ball after `since`.
- **Leaderboard across all cycles**: Aggregates total prediction points per match across every cycle so rankings don't wipe every ~10 minutes.
- **Prediction window transitions**: Over 1 of innings 2 opens during over 20 of innings 1 (same cycle); over 1 of innings 1 for the next cycle opens during over 20 of innings 2. The lock is re-checked in MongoDB at write time.
- **Login rate limit**: Uses `skipSuccessfulRequests: true` so only failed attempts count toward the limit.
- **Demo match always live**: `POST /api/matches/demo/simulate` refuses `action: "stop"`.
- **Direction A colours**: White `#FFFFFF`, ground grey `#EDEFEC`, ink `#17201C`, scoreboard green `#0F4C3A`, ball red `#A3262A` (wickets only), turmeric `#E0A100` (fill/marker with ink text only, never text on white).

## Deployment
`Dockerfile` and `render.yaml` target a single always-on container (no sleeping free tier) with `/api/health` configured as the health check.

## Known Limits
- Single-process WebSocket fan-out and in-memory sliding-window chat rate limiter (Phase 8 adds Redis pub/sub across multiple instances).
- No live match creation UI beyond the seeded `demo` match.
