import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  mongoUri: process.env.MONGODB_URI ?? 'mongodb://localhost:27017/krikbuzz_live',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-in-production',
  adminEmail: process.env.ADMIN_EMAIL ?? 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD ?? 'admin-secret-password',
  adminName: process.env.ADMIN_NAME ?? 'Match Admin',
};
