import http from 'node:http';
import { describe, it, expect, afterEach } from 'vitest';
import WebSocket from 'ws';
import type { BallEvent } from '@krikbuzz/shared';
import { WsHub } from './ws.js';

function makeBall(seq: number, matchId = 'demo'): BallEvent {
  return {
    matchId,
    seq,
    cycle: 1,
    innings: 1,
    over: Math.floor((seq - 1) / 6) + 1,
    ballInOver: ((seq - 1) % 6) + 1,
    batter: 'Arjun Kulkarni',
    nonStriker: 'Rohan Deshmukh',
    bowler: 'Ishaan Sen',
    runs: 1,
    extras: { runs: 0 },
    isLegal: true,
    isWicket: false,
    createdAt: new Date().toISOString(),
  };
}

function collectMessages(ws: WebSocket, count: number): Promise<Array<{ type: string; seq: number }>> {
  return new Promise((resolve, reject) => {
    const msgs: Array<{ type: string; seq: number }> = [];
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${count} messages (got ${msgs.length})`)), 2000);
    ws.on('message', (data) => {
      msgs.push(JSON.parse(data.toString()));
      if (msgs.length >= count) {
        clearTimeout(timer);
        resolve(msgs);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('WsHub', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop()!;
      await fn();
    }
  });

  async function setup(loadBallsSince: (matchId: string, since: number) => Promise<BallEvent[]>) {
    const server = http.createServer();
    const hub = new WsHub(server, { loadBallsSince, heartbeatMs: 60_000 });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('No ephemeral address');
    closers.push(async () => {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    return { hub, port: addr.port };
  }

  it('replays balls after since in order', async () => {
    const dbBalls = [makeBall(3), makeBall(4), makeBall(5)];
    const { port } = await setup(async (_matchId, since) => dbBalls.filter((b) => b.seq > since));

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=2`);
    const got = await collectMessages(ws, 3);
    ws.close();

    expect(got.map((m) => m.type)).toEqual(['ball', 'ball', 'ball']);
    expect(got.map((m) => m.seq)).toEqual([3, 4, 5]);
  });

  it('buffers live balls during DB replay and flushes without duplicates', async () => {
    let releaseReplay!: () => void;
    const replayGate = new Promise<void>((resolve) => {
      releaseReplay = resolve;
    });
    let replayStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      replayStarted = resolve;
    });

    const { hub, port } = await setup(async () => {
      replayStarted();
      await replayGate;
      // DB returns balls 10, 11, 12 (12 was already persisted when live arrived)
      return [makeBall(10), makeBall(11), makeBall(12)];
    });

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=9`);
    const gotPromise = collectMessages(ws, 4);

    await startedPromise;
    // Live ball 12 (duplicate of replay) and 13 (new) arrive during replay
    hub.broadcastBall(makeBall(12));
    hub.broadcastBall(makeBall(13));
    releaseReplay();

    const got = await gotPromise;
    ws.close();

    expect(got.map((m) => m.seq)).toEqual([10, 11, 12, 13]);
  });

  it('isolates rooms by matchId', async () => {
    const { hub, port } = await setup(async () => []);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    await new Promise<void>((resolve) => ws.on('open', resolve));

    const gotPromise = collectMessages(ws, 1);
    hub.broadcastBall(makeBall(1, 'other-match'));
    hub.broadcastBall(makeBall(2, 'demo'));

    const got = await gotPromise;
    ws.close();

    expect(got).toHaveLength(1);
    expect(got[0].seq).toBe(2);
  });
});
