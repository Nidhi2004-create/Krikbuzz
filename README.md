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
