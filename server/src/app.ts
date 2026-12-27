import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { pinoHttp } from 'pino-http';
import type { BallEvent } from '@krikbuzz/shared';
import { authRouter, requireAuth, requireRole } from './auth.js';
import { predictionsRouter } from './predictions.js';
import { createChatRouter, type ChatMessage } from './chat.js';
import { createAskRouter } from './ask.js';
import { summaryRouter } from './summary.js';
import { createLlmClient, type LlmClient } from './llm/index.js';
import { col, logger } from './db.js';
import { MatchSimulator } from './simulator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

const simulateSchema = z.object({
  action: z.enum(['start', 'stop', 'step']).default('step'),
  seed: z.number().int().optional(),
  intervalMs: z.number().int().min(100).max(60000).optional(),
});

export function createApp(
  simulator: MatchSimulator,
  opts: {
    llm?: LlmClient;
    onChatMessage?: (msg: ChatMessage) => void;
  } = {}
) {
  const app = express();
  const llm = opts.llm ?? createLlmClient();
  app.use(cors());
  app.use(express.json());
  app.use(pinoHttp({ logger }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api', predictionsRouter);
  app.use('/api', createChatRouter({ llm, onMessage: opts.onChatMessage }));
  app.use('/api', createAskRouter({ llm }));
  app.use('/api', summaryRouter);

  app.get('/api/matches', async (_req, res) => {
    const docs = await col('matches').find({}).toArray();
    const matches = docs.map((m) => ({
      id: String(m._id),
      title: m.title,
      venue: m.venue ?? '',
      toss: m.toss ?? '',
      teams: m.teams,
      teamDetails: m.teamDetails ?? [],
      status: m.status,
      cycle: m.cycle,
      currentInnings: m.currentInnings,
      lastSeq: m.lastSeq,
      ...(m.target !== undefined ? { target: m.target } : {}),
    }));
    res.json({ matches });
  });

  app.get('/api/matches/:id/balls', async (req, res) => {
    const matchId = req.params.id;
    const sinceParam = req.query.since;
    const since = sinceParam !== undefined ? Number(sinceParam) : 0;
    if (Number.isNaN(since) || since < 0) {
      res.status(400).json({ error: 'Invalid since parameter' });
      return;
    }

    const balls = await col('balls')
      .find<BallEvent>(
        { matchId, seq: { $gt: since } },
        { projection: { _id: 0, createdAtDate: 0 } }
      )
      .sort({ seq: 1 })
      .toArray();

    res.json({ balls });
  });

  app.post(
    '/api/matches/:id/simulate',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      const matchId = req.params.id as string;
      const parsed = simulateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid simulate payload' });
        return;
      }

      const match = await col('matches').findOne({ _id: matchId as unknown as any });
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const { action, seed, intervalMs } = parsed.data;
      if (action === 'start') {
        simulator.start(matchId, intervalMs ?? 2500, seed);
        res.json({ status: 'started', matchId });
        return;
      }
      if (action === 'stop') {
        const stopped = simulator.stop(matchId);
        if (!stopped) {
          res.status(400).json({ error: 'Demo match cannot be stopped' });
          return;
        }
        res.json({ status: 'stopped', matchId });
        return;
      }

      const ball = await simulator.step(matchId, seed);
      res.json({ status: 'stepped', ball });
    }
  );

  // Serve built client on the same origin when present
  if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST));
    app.get(/^(?!\/api(?:\/|$)|\/ws(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(CLIENT_DIST, 'index.html'));
    });
  }

  return app;
}
