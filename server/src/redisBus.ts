import net from 'node:net';
import type { BallEvent, WsCommentaryMessage } from '@krikbuzz/shared';
import type { ChatMessage } from './chat.js';
import { logger } from './db.js';

export type BusEvent =
  | { kind: 'ball'; ball: BallEvent }
  | { kind: 'commentary'; msg: WsCommentaryMessage }
  | { kind: 'chat'; matchId: string; message: ChatMessage };

export interface PubSubBus {
  publish(event: BusEvent): void;
  subscribe(handler: (event: BusEvent) => void): void;
  close(): void;
}

const CHANNEL = 'krikbuzz:events';

function encodeResp(args: string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    out += `$${Buffer.byteLength(arg, 'utf8')}\r\n${arg}\r\n`;
  }
  return out;
}

/**
 * Zero-dependency local event bus (single instance).
 */
export function createLocalBus(): PubSubBus {
  const handlers: Array<(event: BusEvent) => void> = [];
  return {
    publish(event) {
      for (const h of handlers) h(event);
    },
    subscribe(handler) {
      handlers.push(handler);
    },
    close() {
      handlers.length = 0;
    },
  };
}

/**
 * Minimal Redis RESP2 pub/sub bus so 2+ instances share live events without extra SDKs.
 * Only one instance should set RUN_SIMULATOR=true; all instances subscribe and fan out to WS clients.
 */
export function createRedisBus(redisUrl: string): PubSubBus {
  const parsed = new URL(redisUrl);
  const host = parsed.hostname || '127.0.0.1';
  const port = Number(parsed.port || 6379);
  const password = parsed.password ? decodeURIComponent(parsed.password) : '';

  const handlers: Array<(event: BusEvent) => void> = [];

  const pubSocket = net.createConnection({ host, port });
  const subSocket = net.createConnection({ host, port });

  pubSocket.on('error', (err) => logger.warn({ err }, 'Redis pub socket error'));
  subSocket.on('error', (err) => logger.warn({ err }, 'Redis sub socket error'));

  if (password) {
    pubSocket.write(encodeResp(['AUTH', password]));
    subSocket.write(encodeResp(['AUTH', password]));
  }
  subSocket.write(encodeResp(['SUBSCRIBE', CHANNEL]));

  let buffer = '';
  subSocket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    // Match JSON payloads pushed in RESP2 pub/sub message frames
    const lines = buffer.split('\r\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('{"kind":')) {
        try {
          const event = JSON.parse(line) as BusEvent;
          for (const h of handlers) h(event);
        } catch {
          // ignore malformed frames
        }
      }
    }
  });

  return {
    publish(event) {
      const payload = JSON.stringify(event);
      if (pubSocket.writable) {
        pubSocket.write(encodeResp(['PUBLISH', CHANNEL, payload]));
      }
    },
    subscribe(handler) {
      handlers.push(handler);
    },
    close() {
      pubSocket.end();
      subSocket.end();
    },
  };
}

export function createEventBus(): PubSubBus {
  const redisUrl = (process.env.REDIS_URL ?? '').trim();
  if (redisUrl) {
    logger.info({ redisUrl: redisUrl.replace(/:[^:@]+@/, ':***@') }, 'Using Redis pub/sub bus');
    return createRedisBus(redisUrl);
  }
  return createLocalBus();
}
