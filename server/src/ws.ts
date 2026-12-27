import type { Server } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { BallEvent, WsBallMessage, WsCommentaryMessage } from '@krikbuzz/shared';
import { col, logger } from './db.js';

export type LoadBallsSince = (matchId: string, since: number) => Promise<BallEvent[]>;

interface TrackedClient {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  ready: boolean;
  lastSentSeq: number;
  buffer: BallEvent[];
}

export interface WsHubOptions {
  path?: string;
  heartbeatMs?: number;
  maxBufferedBytes?: number;
  loadBallsSince?: LoadBallsSince;
}

const DEFAULT_HEARTBEAT_MS = 30_000;
const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB

async function defaultLoadBallsSince(matchId: string, since: number): Promise<BallEvent[]> {
  return col('balls')
    .find<BallEvent>(
      { matchId, seq: { $gt: since } },
      { projection: { _id: 0, createdAtDate: 0 } }
    )
    .sort({ seq: 1 })
    .toArray();
}

export class WsHub {
  private wss: WebSocketServer;
  private rooms = new Map<string, Set<TrackedClient>>();
  private clients = new Set<TrackedClient>();
  private heartbeatTimer: NodeJS.Timeout;
  private maxBufferedBytes: number;
  private loadBallsSince: LoadBallsSince;

  constructor(server: Server, opts: WsHubOptions = {}) {
    this.maxBufferedBytes = opts.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
    this.loadBallsSince = opts.loadBallsSince ?? defaultLoadBallsSince;

    this.wss = new WebSocketServer({
      server,
      path: opts.path ?? '/ws',
    });

    this.wss.on('connection', (ws, req) => {
      this.handleConnection(ws, req.url ?? '/ws').catch((err) => {
        logger.error({ err }, 'WebSocket connection handling failed');
        try {
          ws.close(1011, 'Internal error');
        } catch {
          // ignore
        }
      });
    });

    const heartbeatMs = opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    this.heartbeatTimer = setInterval(() => this.runHeartbeat(), heartbeatMs);
    this.heartbeatTimer.unref?.();
  }

  private async handleConnection(ws: WebSocket, rawUrl: string): Promise<void> {
    const url = new URL(rawUrl, 'http://localhost');
    const matchId = url.searchParams.get('matchId');
    if (!matchId) {
      ws.close(1008, 'matchId query parameter is required');
      return;
    }

    const sinceRaw = url.searchParams.get('since');
    const since = sinceRaw !== null ? Number(sinceRaw) : 0;
    if (!Number.isFinite(since) || since < 0) {
      ws.close(1008, 'Invalid since query parameter');
      return;
    }

    const client: TrackedClient = {
      ws,
      matchId,
      isAlive: true,
      ready: false,
      lastSentSeq: since,
      buffer: [],
    };

    // 1. Subscribe immediately and buffer live balls during DB replay
    this.clients.add(client);
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    room.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      this.removeClient(client);
    });

    ws.on('error', () => {
      this.removeClient(client);
    });

    // 2. Load retained balls after `since` from DB
    let replayed: BallEvent[] = [];
    try {
      replayed = await this.loadBallsSince(matchId, since);
    } catch (err) {
      logger.error({ err, matchId, since }, 'Failed to replay balls on WS connect');
      this.removeClient(client);
      ws.close(1011, 'Failed to replay balls');
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) {
      this.removeClient(client);
      return;
    }

    // 3. Send replayed balls in order
    for (const ball of replayed) {
      if (ball.seq > client.lastSentSeq) {
        this.sendBall(client, ball);
      }
    }

    // 4. Flush buffered live balls without duplicates
    client.buffer.sort((a, b) => a.seq - b.seq);
    for (const ball of client.buffer) {
      if (ball.seq > client.lastSentSeq) {
        this.sendBall(client, ball);
      }
    }
    client.buffer = [];
    client.ready = true;
  }

  private sendBall(client: TrackedClient, ball: BallEvent): void {
    const msg: WsBallMessage = {
      type: 'ball',
      seq: ball.seq,
      ball,
    };
    if (this.safeSend(client, JSON.stringify(msg))) {
      client.lastSentSeq = ball.seq;
    }
  }

  private safeSend(client: TrackedClient, payload: string): boolean {
    if (client.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (client.ws.bufferedAmount > this.maxBufferedBytes) {
      logger.warn({ matchId: client.matchId, bufferedAmount: client.ws.bufferedAmount }, 'Dropping slow WS client');
      this.removeClient(client);
      client.ws.terminate();
      return false;
    }
    client.ws.send(payload);
    return true;
  }

  private removeClient(client: TrackedClient): void {
    this.clients.delete(client);
    const room = this.rooms.get(client.matchId);
    if (room) {
      room.delete(client);
      if (room.size === 0) {
        this.rooms.delete(client.matchId);
      }
    }
  }

  private runHeartbeat(): void {
    for (const client of this.clients) {
      if (!client.isAlive) {
        logger.debug({ matchId: client.matchId }, 'Terminating unresponsive WS client');
        this.removeClient(client);
        client.ws.terminate();
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        this.removeClient(client);
        client.ws.terminate();
      }
    }
  }

  broadcastBall(ball: BallEvent): void {
    const room = this.rooms.get(ball.matchId);
    if (!room) return;

    for (const client of room) {
      if (!client.ready) {
        client.buffer.push(ball);
        continue;
      }
      if (ball.seq > client.lastSentSeq) {
        this.sendBall(client, ball);
      }
    }
  }

  broadcastCommentary(msg: WsCommentaryMessage): void {
    const room = this.rooms.get(msg.matchId);
    if (!room) return;
    const payload = JSON.stringify(msg);
    for (const client of room) {
      if (client.ready) {
        this.safeSend(client, payload);
      }
    }
  }

  broadcastChat(matchId: string, message: {
    id: string;
    matchId: string;
    userId: string;
    userName: string;
    text: string;
    createdAt: string;
  }): void {
    const room = this.rooms.get(matchId);
    if (!room) return;
    const payload = JSON.stringify({ type: 'chat', message });
    for (const client of room) {
      if (client.ready) {
        this.safeSend(client, payload);
      }
    }
  }

  getClientCount(matchId?: string): number {
    if (matchId) return this.rooms.get(matchId)?.size ?? 0;
    return this.clients.size;
  }

  close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    for (const client of this.clients) {
      try {
        client.ws.terminate();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    this.rooms.clear();
    return new Promise((resolve) => this.wss.close(() => resolve()));
  }
}
