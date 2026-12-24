import { describe, expect, it } from 'vitest';
import { parseOrigins } from '../apps/server/src/config/env.js';

describe('FRONTEND_URL', () => {
  it('forgives slashes, spaces and empty entries', () => {
    expect(parseOrigins('https://a.app/, https://b.app ,,http://localhost:3000')).toEqual([
      'https://a.app',
      'https://b.app',
      'http://localhost:3000',
    ]);
  });
});
