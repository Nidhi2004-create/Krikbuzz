# Architecture — Krikbuzz Live

Krikbuzz Live runs as one deployable TypeScript service: Express serves the REST API, the WebSocket endpoint (`/ws`), and the built React client (`client/dist`) from the same origin.

## Diagram

```mermaid
flowchart LR
  Sim["MatchSimulator (2.5s tick)"] -->|"1. save first"| Mongo["MongoDB Atlas"]
  Sim -->|"2. publish ball"| Bus["Event Bus (local / Redis pub/sub)"]
  Sim -->|"3. queue async"| Comm["CommentaryQueue"]
  Comm -->|"type: commentary"| Bus
  Bus --> WsHub["WsHub (/ws?matchId=&since=)"]
  Client["React + Vite + PWA"] <-->|"REST /api/*"| Express["Express API"]
  Client <-->|"WS /ws"| WsHub
  Express --> Mongo
  Express --> LLM["Gemini / Groq"]
```

## Data model (MongoDB)

| Collection | Key fields | Indexes |
|---|---|---|
| `users` | `email`, `passwordHash`, `name`, `role` (`fan` \| `admin`), `createdAt` | Unique `{ email: 1 }` |
| `matches` | `_id` (`"demo"`), `title`, `venue`, `toss`, `teams`, `teamDetails` (fictional squads + badge colours), `status`, `cycle`, `currentInnings`, `lastSeq`, `target?` | `_id` (string) |
| `balls` | `matchId`, `seq`, `cycle`, `innings`, `over` (1-indexed), `ballInOver`, `batter`, `nonStriker`, `bowler`, `runs`, `extras`, `isLegal`, `isWicket`, `wicketKind?`, `shotAngleDeg?`, `commentary?`, `createdAt`, `createdAtDate` | Unique `{ matchId: 1, seq: 1 }`; query `{ matchId: 1, cycle: 1, innings: 1, over: 1 }`; 48h TTL partial index on `createdAtDate` where `matchId: "demo"` |
| `predictions` | `userId`, `userName`, `matchId`, `cycle`, `innings`, `over`, `bucket` (`0-5` \| `6-10` \| `11+`), `points?`, `actualRuns?`, `scoredAt?`, `createdAt` | Unique `{ userId: 1, matchId: 1, cycle: 1, innings: 1, over: 1 }` |
| `chatMessages` | `matchId`, `userId`, `userName`, `text`, `createdAt` | `{ matchId: 1, createdAt: -1 }` |

## Key flows

- **WebSocket replay (`server/src/ws.ts`, `client/src/hooks/useMatchSocket.ts`)**: on connect, the server subscribes the socket and buffers live balls *first*, reads MongoDB for `seq > since`, sends those in order, then flushes the buffer skipping any `seq <= lastSentSeq`. Clients ignore duplicates, backfill gaps over REST, and reconnect with exponential backoff + jitter.
- **Predictions (`server/src/predictions.ts`)**: overs are 1-indexed. Fans predict over `O + 1` while over `O` is in play; during over 20, over 1 of the next innings (or next cycle) opens. The lock is re-checked in MongoDB at write time, scoring runs idempotently (`scoredAt: { $exists: false }`), and the leaderboard sums points across all cycles.
- **Chat (`server/src/chat.ts`)**: sliding window of 5 messages per 10 s per user (`429`), then local EN/Hinglish blocklist + LLM moderation with a 1.5 s timeout (`422` if blocked; never broadcast).
- **AI guardrails (`server/src/commentary.ts`, `server/src/ask.ts`)**: commentary uses only one ball's fields in a background queue with template fallback. Ask the Match classifies questions into 8 fixed queries (or `unknown`), runs deterministic server-side math, lets the LLM only rephrase those facts, and rejects any reply containing a number or roster name not in the facts.
- **Scaling (`server/src/redisBus.ts`)**: setting `REDIS_URL` turns on a Redis pub/sub bus so multiple instances fan out live events while only one runs the simulator (`RUN_SIMULATOR=false` on replicas).

## Trade-offs

| Choice | What I gained | What it costs |
|---|---|---|
| **Persist first, then broadcast** | No ball is ever broadcast without being saved, so reconnecting fans always catch up cleanly. | Adds one MongoDB write before each broadcast (~a few ms per 2.5 s ball). |
| **Pure `deriveScorecard()` from balls** | One source of truth for score, overs, run rate, and Q&A — impossible for cached totals to drift. | Scans the innings' ball list on each Ask/summary query (fine for T20 ~120 balls; would snapshot per `(matchId, seq)` at high read volume). |
| **48h TTL on `demo` balls + monotonic `seq`** | Keeps MongoDB storage bounded (~34.5k balls/day) while never reusing `seq` across cycles. | Clients can only replay up to the last 48 hours of demo balls. |
| **Local blocklist + LLM moderation (fail open to local)** | Chat stays protected and fast even if the LLM is down, slow, or has no key. | Subtle abuse can slip through during an LLM outage. |
| **Fixed-intent Ask + fact-check guard** | Stops the AI from inventing stats, scores, or player names. | Can only answer the 8 supported question types instead of arbitrary open-ended questions. |
| **Single-origin Express + built client** | One container, one port, no CORS headaches, simpler WebSocket URLs and deployment. | Client and server scale/deploy together instead of independently on a CDN. |
| **Zero-dependency RESP2 Redis bus** | No extra client SDK needed for basic pub/sub across 2+ instances. | Minimal implementation — for production clusters, a full client like `ioredis` would handle reconnects and cluster slots better. |

## What breaks first at 100,000 fans

1. **Single-process WebSocket fan-out** (`server/src/ws.ts`): serialize JSON once per ball and spread sockets across multiple stateless nodes connected via Redis pub/sub.
2. **Reconnect replay storms on MongoDB**: cache the last ~250–500 balls in Redis/RAM per match so reconnects don't hammer the database.
3. **In-memory chat rate limiter** (`server/src/chat.ts`): move the sliding window to Redis so limits hold across instances.
4. **Leaderboard aggregations**: maintain a materialized leaderboard updated atomically when each over is scored.
