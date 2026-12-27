# Krikbuzz Live — Walkthrough Notes

Answers below reference the code actually built in this repository.

## 1. How does a reconnecting fan get the missed balls?

Both the server and client defend against dropped or duplicated balls:

- **Server (`server/src/ws.ts`, `WsHub.handleConnection`)**:
  1. When a socket connects to `/ws?matchId=<id>&since=<seq>`, it **subscribes to the match room immediately** with `ready = false` and starts pushing any live balls into `client.buffer`.
  2. Only *after* subscribing does it query MongoDB (`loadBallsSince(matchId, since)`) for every retained ball with `seq > since`, sorted ascending.
  3. It sends the replayed balls in order, updating `client.lastSentSeq` on each send.
  4. It sorts and flushes `client.buffer`, skipping any ball where `ball.seq <= client.lastSentSeq`, then flips `ready = true`.
  - Why this order? If you queried the DB first and subscribed second, a ball persisted in between would vanish. Buffering first closes that window, and comparing against `lastSentSeq` removes duplicates.
- **Client (`client/src/hooks/useMatchSocket.ts`)**:
  - Tracks `lastSeqRef` and `seenSeqsRef`. Duplicates (`seq <= lastSeq`) are ignored.
  - On gap detection (`incomingSeq > lastSeq + 1`), it immediately calls `GET /api/matches/:id/balls?since=<lastSeq - 1>` to backfill the missing range.
  - On disconnect, it reconnects with exponential backoff (`500ms * 2^attempt`, capped at `15s`) plus random jitter (`0..400ms`), passing the latest `since=${lastSeqRef.current}`.
- **Storage note**: `balls` has a 48-hour TTL index on `createdAtDate` for `demo`, while `matches.lastSeq` strictly increases and never resets across cycles.

## 2. How do you stop the AI inventing stats?

Implemented in `server/src/ask.ts`:

1. **Intent-only routing**: The LLM never computes cricket stats and never sees the full ball log. `classifyIntent()` only maps the user's question (treated strictly as data) to one of 8 fixed queries (`top_scorer`, `bowler_figures`, `score`, `run_rate`, `last_over`, `boundaries`, `wickets`, `partnership`) or `unknown`.
2. **Deterministic query**: `runMatchQuery()` uses our pure `deriveScorecard()` function on the current cycle's balls to produce a `FactResult` containing exact `facts`, a deterministic `templateAnswer`, `allowedPlayers`, and `allowedNumbers`.
3. **Rephrase + bouncer check**: If an LLM key is configured, the LLM may only rephrase `JSON.stringify(fact.facts)`. Before returning the sentence, `isFactChecked()` checks:
   - Every number regex-matched (`/\d+(?:\.\d+)?/g`) in the candidate exists in `fact.allowedNumbers`.
   - No match-roster player name appears unless it was already present in the fact's values/template.
   - If either check fails (or the LLM times out), the server discards the LLM output and returns `fact.templateAnswer`.
4. **Commentary**: `server/src/commentary.ts` passes only the single ball's fields to the LLM in a background queue, with `templateCommentary(ball)` as fallback on timeout/quota error.

## 3. What breaks first at 100,000 fans, and what would you change?

In order of what breaks first in the current code:

1. **Single-process WebSocket memory & event-loop fan-out (`server/src/ws.ts`)**:
   - `WsHub.broadcastBall()` loops over every socket in `this.rooms.get(matchId)` synchronously and calls `JSON.stringify(msg)` per ball per client (easy win: serialize once outside the loop!). At 100k sockets, one Node process runs out of file descriptors, memory, and CPU during broadcast bursts.
   - **Fix**: Run multiple stateless WS edge nodes behind a load balancer, connect them with **Redis pub/sub** (so only one leader runs `MatchSimulator`), serialize the payload once per ball, and cap per-client buffers aggressively.
2. **MongoDB replay storm on reconnect (`server/src/ws.ts`)**:
   - When a server restarts or a network blip drops 50k fans at once, every reconnect hits `balls.find({ matchId, seq: { $gt: since } })`.
   - **Fix**: Cache the last ~250–500 balls in memory / Redis ring buffer per match so almost all reconnects replay from RAM instead of MongoDB, and add jittered client backoff (already implemented on the client).
3. **In-memory chat rate limiter (`server/src/chat.ts`)**:
   - `SlidingWindowLimiter` uses a process-local `Map<string, number[]>`, so across multiple instances users could exceed 5 msg / 10s, and it doesn't evict idle keys.
   - **Fix**: Move the sliding window to Redis (`ZSET` or Lua script) with TTL.
4. **Leaderboard aggregation & full-innings reads (`server/src/predictions.ts`, `server/src/ask.ts`)**:
   - Aggregating all cycles on every `GET /leaderboard` and scanning all balls on every `POST /ask` becomes expensive under load.
   - **Fix**: Maintain a materialized `leaderboard` collection updated atomically on over scoring, and cache the derived scorecard snapshot per `(matchId, seq)` in Redis/memory.
