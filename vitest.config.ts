import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@witches/shared-types': path.resolve(__dirname, 'packages/shared-types/src/index.ts'),
      '@witches/validation': path.resolve(__dirname, 'packages/validation/src/index.ts'),
      '@witches/game-core': path.resolve(__dirname, 'packages/game-core/src/index.ts'),
      '@witches/game-modes': path.resolve(__dirname, 'packages/game-modes/src/index.ts'),
      'socket.io': path.resolve(__dirname, 'apps/server/node_modules/socket.io'),
      'socket.io-client': path.resolve(__dirname, 'apps/web/node_modules/socket.io-client'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 20000,
  },
});
