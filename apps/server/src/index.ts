import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { MemoryStore } from './persistence/memory-store.js';
import { PrismaStore } from './persistence/prisma-store.js';
import { registerSocketHandlers } from './websocket/socket-handler.js';

async function bootstrap() {
  const store = env.USE_MEMORY_STORE ? new MemoryStore() : new PrismaStore();
  console.log(
    `[WITCHES] Starting server using ${
      env.USE_MEMORY_STORE ? 'MemoryStore (dev/test)' : 'PrismaStore (PostgreSQL)'
    }`
  );

  const { app, roomService, gameService } = createApp(store);
  const httpServer = http.createServer(app);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.FRONTEND_URL.split(',').map((s) => s.trim()),
      credentials: true,
    },
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  registerSocketHandlers(io, store, roomService, gameService);

  const recovered = await gameService.recoverActiveGames();
  if (recovered.length > 0) {
    console.log(`[WITCHES] Recovered ${recovered.length} active game(s) from persistence.`);
  }

  httpServer.listen(env.PORT, () => {
    console.log(`[WITCHES] Server listening on http://localhost:${env.PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`[WITCHES] Received ${signal}, shutting down gracefully...`);
    gameService.clearAllTimers();
    io.close(() => {
      httpServer.close(() => {
        process.exit(0);
      });
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('[WITCHES] Fatal startup error:', err);
  process.exit(1);
});
