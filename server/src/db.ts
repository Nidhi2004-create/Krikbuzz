import { MongoClient, Db, Collection, Document } from 'mongodb';
import pino from 'pino';
import { DEMO_RETENTION_HOURS } from '@krikbuzz/shared';
import { config } from './config.js';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (config.nodeEnv === 'test' ? 'silent' : 'info'),
});

let client: MongoClient | null = null;
let db: Db | null = null;

export async function connectDb(uri = config.mongoUri): Promise<Db> {
  if (db) return db;
  client = new MongoClient(uri);
  await client.connect();
  db = client.db();
  await ensureIndexes(db);
  return db;
}

export function getDb(): Db {
  if (!db) throw new Error('Database not connected. Call connectDb() first.');
  return db;
}

export async function closeDb(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

export function col<T extends Document = Document>(name: string): Collection<T> {
  return getDb().collection<T>(name);
}

export async function ensureIndexes(database: Db): Promise<void> {
  await database.collection('users').createIndex({ email: 1 }, { unique: true });

  await database.collection('balls').createIndex({ matchId: 1, seq: 1 }, { unique: true });
  await database.collection('balls').createIndex({ matchId: 1, cycle: 1, innings: 1, over: 1 });
  // 48-hour TTL retention for demo balls (never reuses seq because matches.lastSeq is monotonic)
  await database.collection('balls').createIndex(
    { createdAtDate: 1 },
    {
      expireAfterSeconds: DEMO_RETENTION_HOURS * 3600,
      partialFilterExpression: { matchId: 'demo' },
    }
  );

  await database.collection('predictions').createIndex(
    { userId: 1, matchId: 1, cycle: 1, innings: 1, over: 1 },
    { unique: true }
  );

  await database.collection('chatMessages').createIndex({ matchId: 1, createdAt: -1 });
}
