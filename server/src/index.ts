import http from 'node:http';
import { DEMO_MATCH_ID } from '@krikbuzz/shared';
import { config } from './config.js';
import { connectDb, closeDb, logger } from './db.js';
import { seedDatabase } from './seed.js';
import { MatchSimulator } from './simulator.js';
import { createApp } from './app.js';
import { WsHub } from './ws.js';
import { scoreOverPredictions } from './predictions.js';
import { createLlmClient } from './llm/index.js';
import { CommentaryQueue } from './commentary.js';
import { createEventBus } from './redisBus.js';

async function main() {
  await connectDb();
  await seedDatabase();

  const llm = createLlmClient();
  const bus = createEventBus();
  const simulator = new MatchSimulator();
  const app = createApp(simulator, {
    llm,
    onChatMessage: (msg) => {
      bus.publish({ kind: 'chat', matchId: msg.matchId, message: msg });
    },
  });
  const server = http.createServer(app);
  const wsHub = new WsHub(server);

  bus.subscribe((event) => {
    if (event.kind === 'ball') wsHub.broadcastBall(event.ball);
    else if (event.kind === 'commentary') wsHub.broadcastCommentary(event.msg);
    else if (event.kind === 'chat') wsHub.broadcastChat(event.matchId, event.message);
  });

  const commentaryQueue = new CommentaryQueue(llm, (msg) => {
    bus.publish({ kind: 'commentary', msg });
  });

  // Persist-first happens inside simulator.step; publish to bus (local or Redis pub/sub)
  simulator.setOnBall((ball) => {
    bus.publish({ kind: 'ball', ball });
    commentaryQueue.enqueue(ball);
  });

  // Idempotent scoring when an over completes or innings ends mid-over
  simulator.setOnOverComplete(({ matchId, cycle, innings, over }) => {
    scoreOverPredictions(matchId, cycle, innings, over).catch((err) => {
      logger.error({ err, matchId, cycle, innings, over }, 'Over prediction scoring failed');
    });
  });

  // Only one instance runs the simulator when scaling horizontally (RUN_SIMULATOR=false on replicas)
  if (process.env.RUN_SIMULATOR !== 'false') {
    simulator.start(DEMO_MATCH_ID, 2500);
  } else {
    logger.info('RUN_SIMULATOR=false; subscribing to pub/sub events only');
  }

  server.listen(config.port, () => {
    logger.info({ port: config.port }, 'Krikbuzz Live server listening');
  });

  const shutdown = async () => {
    simulator.stopAll();
    bus.close();
    await wsHub.close();
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.error(err, 'Failed to start server');
  process.exit(1);
});
