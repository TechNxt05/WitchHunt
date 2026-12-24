import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config({ path: '../../.env' });
dotenv.config();

const isProd = process.env.NODE_ENV === 'production';

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (isProd) {
    throw new Error('JWT_SECRET must be set (min 16 chars) in production.');
  }
  // Ephemeral dev secret only in non-production
  return crypto.createHash('sha256').update('witches-dev-secret-local').digest('hex');
}

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  IS_PROD: isProd,
  PORT: Number(process.env.PORT ?? 4000),
  FRONTEND_URL: process.env.FRONTEND_URL ?? 'http://localhost:3000',
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  JWT_SECRET: getJwtSecret(),
  ADMIN_API_KEY: process.env.ADMIN_API_KEY ?? (isProd ? '' : 'dev-admin-key'),
  USE_MEMORY_STORE:
    process.env.USE_MEMORY_STORE === 'true' || !process.env.DATABASE_URL,
};
