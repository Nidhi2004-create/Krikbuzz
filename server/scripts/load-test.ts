import http from 'node:http';
import WebSocket from 'ws';
import type { BallEvent } from '@krikbuzz/shared';
import { WsHub } from '../src/ws.js';

const CLIENT_COUNT = Number(process.env.CLIENTS ?? 50);
const BALL_COUNT = Number(process.env.BALLS ?? 20);
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 40);

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

function makeBall(seq: number): BallEvent {
  return {
    matchId: 'demo',
    seq,
    cycle: 1,
    innings: 1,
    over: Math.floor((seq - 1) / 6) + 1,
    ballInOver: ((seq - 1) % 6) + 1,
    batter: 'S. Yadav',
    nonStriker: 'T. Varma',
    bowler: 'M. Siraj',
    runs: seq % 4 === 0 ? 4 : 1,
    extras: { runs: 0 },
    isLegal: true,
    isWicket: false,
    createdAt: new Date().toISOString(),
  };
}

async function run() {
  const server = http.createServer();
  const hub = new WsHub(server, {
    loadBallsSince: async () => [],
    heartbeatMs: 60_000,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('No ephemeral port');

  const wsUrl = `ws://127.0.0.1:${addr.port}/ws?matchId=demo&since=0`;
  const sentAt = new Map<number, number>();
  const receivedPerClient: Array<Set<number>> = Array.from({ length: CLIENT_COUNT }, () => new Set());
  const latencies: number[] = [];

  const sockets = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) =>
      new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
        ws.on('message', (raw) => {
          const now = performance.now();
          const msg = JSON.parse(raw.toString()) as { type: string; seq: number };
          if (msg.type === 'ball') {
            receivedPerClient[idx].add(msg.seq);
            const t0 = sentAt.get(msg.seq);
            if (t0 !== undefined) {
              latencies.push(now - t0);
            }
          }
        });
      })
    )
  );

  for (let seq = 1; seq <= BALL_COUNT; seq++) {
    sentAt.set(seq, performance.now());
    hub.broadcastBall(makeBall(seq));
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }

  // Brief settle window
  await new Promise((r) => setTimeout(r, 150));

  let totalMissed = 0;
  for (const set of receivedPerClient) {
    totalMissed += BALL_COUNT - set.size;
  }

  latencies.sort((a, b) => a - b);
  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const max = latencies.length > 0 ? latencies[latencies.length - 1] : 0;

  console.log(
    JSON.stringify(
      {
        clients: CLIENT_COUNT,
        ballsBroadcast: BALL_COUNT,
        expectedDeliveries: CLIENT_COUNT * BALL_COUNT,
        receivedDeliveries: latencies.length,
        missedBalls: totalMissed,
        latencyMs: {
          p50: Number(p50.toFixed(2)),
          p95: Number(p95.toFixed(2)),
          max: Number(max.toFixed(2)),
        },
      },
      null,
      2
    )
  );

  for (const ws of sockets) ws.close();
  await hub.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));

  if (totalMissed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
