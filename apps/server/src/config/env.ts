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

/**
 * Browsers send the site's address without a slash at the end, so a copied
 * "https://site.app/" would otherwise lock the whole site out.
 */
export function parseOrigins(list: string): string[] {
  return list.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
}

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  IS_PROD: isProd,
  PORT: Number(process.env.PORT ?? 4000),
  FRONTEND_ORIGINS: parseOrigins(process.env.FRONTEND_URL ?? 'http://localhost:3000'),
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  JWT_SECRET: getJwtSecret(),
  ADMIN_API_KEY: process.env.ADMIN_API_KEY ?? (isProd ? '' : 'dev-admin-key'),
  USE_MEMORY_STORE:
    process.env.USE_MEMORY_STORE === 'true' || !process.env.DATABASE_URL,
};
