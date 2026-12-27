import http from 'node:http';
import { describe, it, expect, afterEach } from 'vitest';
import { createApp } from './app.js';
import { MatchSimulator } from './simulator.js';

describe('API contract', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop()!;
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  async function startServer() {
    const app = createApp(new MatchSimulator());
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('No address');
    return `http://127.0.0.1:${addr.port}`;
  }

  it('GET /api/health returns exactly {"status":"ok"}', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: 'ok' });
    expect(Object.keys(body)).toEqual(['status']);
  });

  it('rejects unauthenticated simulate request with 401', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'step' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated chat request with 401', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'hello' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated prediction request with 401', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    expect(res.status).toBe(401);
  });
});
