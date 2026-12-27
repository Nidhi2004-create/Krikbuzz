# Krikbuzz Live

A real-time cricket match centre I built to feel like a ground scoreboard instead of a generic dashboard — readable outdoors, with live ball-by-ball updates, an animated SVG field view, over predictions, fan chat, ball commentary, and Q&A.

**Live demo:** https://krikbuzz-jxfb.onrender.com/

## How it works

```mermaid
flowchart LR
  Sim["MatchSimulator (2.5s tick)"] -->|"1. save first"| Mongo["MongoDB Atlas"]
  Sim -->|"2. broadcast"| Bus["Event Bus (local / Redis)"]
  Sim -->|"3. async queue"| Comm["CommentaryQueue"]
  Comm -->|"commentary"| Bus
  Bus --> WsHub["WsHub (/ws)"]
  Client["React + Vite Client"] <-->|"REST /api/*"| Express["Express (one origin)"]
  Client <-->|"WS /ws"| WsHub
  Express --> Mongo
  Express --> LLM["Gemini / Groq"]
```

Express serves the API, WebSockets, and the built React app from a single origin. More details are in [ARCHITECTURE.md](./ARCHITECTURE.md) and [docs/walkthrough.md](./docs/walkthrough.md).

## Folders

- `shared/` — shared TypeScript types and constants (`FIRST_OVER = 1`, `MAX_OVERS = 20`, `DEMO_RETENTION_HOURS = 48`)
- `server/` — Express API, WebSocket hub, MongoDB indexes/seed, auth, simulator, predictions, chat, commentary, Ask Q&A, summary, Redis pub/sub, and tests
- `client/` — React + Vite + Tailwind app, inline SVG ground view, resizable side panels, and PWA service worker
- `docs/` — walkthrough notes (`walkthrough.md`)

## Local setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your values (your real `.env` is ignored by `.gitignore`):
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*
3. Build everything:
   ```bash
   npm run build
   ```
4. Seed the admin account and the `demo` match:
   ```bash
   npm run seed
   ```
5. Start the server:
   ```bash
   npm start --workspace=server
   ```
6. Open `http://localhost:4000`.

## Environment variables

| Variable | What it does | Default |
|---|---|---|
| `PORT` | HTTP and WebSocket port | `4000` |
| `NODE_ENV` | `development` or `production` | `development` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/krikbuzz_live` |
| `JWT_SECRET` | Secret for signing JWT tokens | required in production |
| `ADMIN_EMAIL` | Seeded admin email | see `.env.example` |
| `ADMIN_PASSWORD` | Seeded admin password | see `.env.example` |
| `ADMIN_NAME` | Display name for admin | `Match Admin` |
| `LLM_PROVIDER` | `gemini` or `groq` | `gemini` |
| `LLM_API_KEY` | Optional key (falls back to templates/local filter if empty) | empty |
| `LLM_MODEL` | Model name | `gemini-2.5-flash` |
| `REDIS_URL` | Optional Redis URL for running multiple instances | empty |
| `RUN_SIMULATOR` | Set `false` on extra instances when scaling | `true` |

## Test logins

- **Fan**: use **Create fan account** in the UI, or `POST /api/auth/signup` with `{ email, password, name }`. Signup always creates a `fan`.
- **Admin**: created automatically by `npm run seed` (and on startup) using `ADMIN_EMAIL` and `ADMIN_PASSWORD` from your `.env`. I didn't put real passwords in the repo.

## Running tests & load test

```bash
npm test
npx tsx server/scripts/load-test.ts
```

Latest run:
- Unit & contract tests: **8 test files, 27/27 passed**
- 50-client WebSocket load test: **1000/1000 delivered, 0 missed balls, p50 6.22 ms, p95 15.06 ms, max 25.73 ms**

## Feature status

- [x] Auth and roles (`bcryptjs`, JWT Bearer auth, failed-only login rate limit)
- [x] Live feed with monotonic `seq`, `cycle` tracking, and 48h TTL on demo balls
- [x] WebSocket replay (subscribe + buffer + DB catch-up + dedup), gap-fetch, backoff + jitter, ping/pong, slow-client drop
- [x] Pure `deriveScorecard()` handling wides, no-balls, `12.3` overs, and run rate
- [x] Fictional match data stored in MongoDB (`Deccan Hawks` vs `Malabar Waves`), SVG badges, initials avatars, and Teams tab
- [x] Animated top-down SVG ground view driven by stored `shotAngleDeg` (respects reduced motion)
- [x] Draggable left/right dividers (min `280px`, max `40%`, feed `>= 360px`) and collapsible right strip
- [x] Over predictions (server-side lock, over 20 boundary, idempotent 10/3/0 scoring) and cross-cycle leaderboard
- [x] Fan chat with 5 msg / 10s sliding-window rate limit (`429`) and local EN/Hinglish + LLM moderation (`422`)
- [x] Background commentary queue linked by `seq` with template fallback
- [x] Ask the Match with 8 fixed queries, server-side math, and fact-check guard
- [x] Redis pub/sub bus (`REDIS_URL` + `RUN_SIMULATOR=false`), innings summary (`/summary`), installable PWA + offline scorecard

## Some decisions I made

- **48-hour demo retention**: one ball every 2.5 s is ~34,500 balls/day, so `demo` balls expire after 48 hours via a TTL index while `matches.lastSeq` keeps going up and never reuses `seq`.
- **Cross-cycle leaderboard**: sums points across all cycles for a match so scores don't wipe every ~10 minutes.
- **Over 20 transition**: over 1 of the next innings (or next cycle) opens during over 20 of the current innings so fans actually have time to predict.
- **Failed-only login limit**: successful logins don't count toward the rate limit, so test clients sharing an IP won't lock each other out.
- **Demo stays live**: `POST /api/matches/demo/simulate` won't stop the `demo` match.

## AI usage log

**In the app** (via `server/src/llm/index.ts`, Gemini or Groq):
- **Chat moderation**: short timeout (1.5 s) returning `ALLOW` or `BLOCK`. The local EN/Hinglish blocklist runs first and stays active if the LLM is down.
- **Ball commentary**: background queue using only that single ball's fields, with a template fallback so every ball still gets a line.
- **Ask the Match**: classifies the question into 1 of 8 fixed queries (or `unknown`) and rephrases the server's facts. A guard checks every number and player name in the reply and falls back to the template if anything doesn't match.

**While building**:
- I used an AI coding assistant to help speed up boilerplate, tests, and docs, and ran the build, unit tests, and 50-client load test myself.

## Deployment

`Dockerfile` and `render.yaml` are set up to deploy the server and built client as one service with `/api/health` as the health check.

## Known limits

- Default chat rate limiter and recent-ball replay queries assume a single instance unless `REDIS_URL` is configured.
- Only the seeded `demo` match is included out of the box (no UI to create extra matches yet).
