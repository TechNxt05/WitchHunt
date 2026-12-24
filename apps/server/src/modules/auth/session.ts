import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';

export interface SessionPayload {
  userId: string;
  role: 'PLAYER' | 'ADMIN';
  isGuest: boolean;
}

export function signSessionToken(payload: SessionPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: '30d',
    issuer: 'witches-server',
  });
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      issuer: 'witches-server',
    });
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof decoded.userId === 'string'
    ) {
      return {
        userId: decoded.userId,
        role: decoded.role === 'ADMIN' ? 'ADMIN' : 'PLAYER',
        isGuest: Boolean(decoded.isGuest),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
