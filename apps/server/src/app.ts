import { GAME_MODE_CATALOG, ROLES } from '@witches/game-modes';
import {
  createRoomSchema,
  guestSessionRequestSchema,
  joinRoomSchema,
  reportPlayerSchema,
  roomCodeSchema,
} from '@witches/validation';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import {
  hashToken,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from './modules/auth/session.js';
import { KeyedMutex } from './lib/keyed-mutex.js';
import { GameService } from './modules/games/game-service.js';
import { RoomService } from './modules/rooms/room-service.js';
import type { DataStore } from './persistence/store.js';

export interface AppContext {
  app: express.Express;
  store: DataStore;
  roomService: RoomService;
  gameService: GameService;
}

interface AuthedRequest extends Request {
  session?: SessionPayload;
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.['witches_session'];
  return typeof cookieToken === 'string' ? cookieToken : null;
}

/** Express 4 ignores rejected promises, which would leave the request hanging. */
function route(handler: (req: AuthedRequest, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).catch(next);
  };
}

export function createApp(store: DataStore): AppContext {
  const app = express();
  const locks = new KeyedMutex();
  const roomService = new RoomService(store, locks);
  const gameService = new GameService(store, locks);

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  const requireAuth = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const token = extractToken(req);
      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Invalid or expired session' });
        return;
      }
      const player = await store.getPlayerById(payload.userId);
      if (!player) {
        res.status(401).json({ error: 'Player session not found' });
        return;
      }
      req.session = payload;
      next();
    } catch (err) {
      next(err);
    }
  };

  app.get('/health', route(async (_req, res) => {
    const db = await store.checkHealth();
    res.status(db.ok ? 200 : 503).json({
      status: db.ok ? 'ok' : 'degraded',
      database: db.ok ? 'connected' : 'unavailable',
      latencyMs: db.latencyMs,
      timestamp: new Date().toISOString(),
    });
  }));

  app.post('/api/auth/guest', route(async (req, res) => {
    const parsed = guestSessionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      return;
    }

    const existingToken = extractToken(req);
    const existingPayload = existingToken ? verifySessionToken(existingToken) : null;

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const tempPlayer = await store.createOrUpdateGuest(
      existingPayload?.userId ?? null,
      parsed.data.displayName,
      parsed.data.avatar ?? 'moon',
      hashToken(`${Date.now()}-${Math.random()}`),
      expiresAt
    );

    const token = signSessionToken({
      userId: tempPlayer.userId,
      role: tempPlayer.role,
      isGuest: tempPlayer.isGuest,
    });

    res.cookie('witches_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.IS_PROD,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    res.json({ token, player: tempPlayer });
  }));

  app.get('/api/auth/me', requireAuth, route(async (req, res) => {
    const player = await store.getPlayerById(req.session!.userId);
    res.json({ player });
  }));

  app.get('/api/modes', (_req, res) => {
    res.json({
      modes: GAME_MODE_CATALOG,
      roles: ROLES,
    });
  });

  app.get('/api/rooms', route(async (_req, res) => {
    const rooms = await store.listPublicRooms();
    res.json({ rooms });
  }));

  app.post('/api/rooms', requireAuth, route(async (req, res) => {
    const parsed = createRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid room settings' });
      return;
    }
    let player = await store.getPlayerById(req.session!.userId);
    if (!player) {
      res.status(401).json({ error: 'Player not found' });
      return;
    }
    if (parsed.data.displayName) {
      player = await store.updateProfile(
        player.userId,
        parsed.data.displayName,
        parsed.data.avatar ?? player.avatar
      );
    }
    try {
      const room = await roomService.createRoom(player, parsed.data.settings);
      res.status(201).json({ room });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to create room',
      });
    }
  }));

  app.get('/api/rooms/:code', route(async (req, res) => {
    const parsed = roomCodeSchema.safeParse(req.params.code);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid room code format' });
      return;
    }
    const room = await store.getRoomByCode(parsed.data);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({ room });
  }));

  app.post('/api/rooms/:code/join', requireAuth, route(async (req, res) => {
    const parsed = joinRoomSchema.safeParse({
      ...req.body,
      roomCode: req.params.code,
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid join request' });
      return;
    }
    try {
      let player = await store.getPlayerById(req.session!.userId);
      if (!player) {
        res.status(401).json({ error: 'Player not found' });
        return;
      }
      if (parsed.data.displayName) {
        player = await store.updateProfile(
          player.userId,
          parsed.data.displayName,
          parsed.data.avatar ?? player.avatar
        );
      }
      const room = await roomService.joinRoom(
        parsed.data.roomCode,
        player,
        parsed.data.asSpectator
      );
      res.json({ room });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to join room' });
    }
  }));

  app.get('/api/profile', requireAuth, route(async (req, res) => {
    const profile = await store.getPlayerProfileView(req.session!.userId);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.json({ profile });
  }));

  app.patch('/api/profile', requireAuth, route(async (req, res) => {
    const parsed = guestSessionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile' });
      return;
    }
    const updated = await store.updateProfile(
      req.session!.userId,
      parsed.data.displayName,
      parsed.data.avatar ?? 'moon'
    );
    res.json({ player: updated });
  }));

  app.post('/api/reports', requireAuth, route(async (req, res) => {
    const parsed = reportPlayerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid report' });
      return;
    }
    await store.reportPlayer(
      req.session!.userId,
      parsed.data.reportedPlayerId,
      parsed.data.reason,
      parsed.data.gameId
    );
    res.status(201).json({ ok: true });
  }));

  app.get('/api/admin/dashboard', route(async (req, res) => {
    const adminKey = req.headers['x-admin-key'];
    const token = extractToken(req);
    const payload = token ? verifySessionToken(token) : null;

    const isKeyValid =
      Boolean(env.ADMIN_API_KEY) &&
      typeof adminKey === 'string' &&
      adminKey === env.ADMIN_API_KEY;
    const isAdminSession = payload?.role === 'ADMIN';

    if (!isKeyValid && !isAdminSession) {
      res.status(403).json({ error: 'Admin authorization required' });
      return;
    }

    const dashboard = await store.getAdminDashboard();
    res.json({ dashboard });
  }));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Unknown API endpoint' });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    // Malformed or oversized JSON carries its own 4xx status.
    const status = (err as Error & { status?: number }).status;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: 'The request could not be read' });
      return;
    }
    store.recordServerError(err.message);
    res.status(500).json({ error: 'Internal server error' });
  });

  return { app, store, roomService, gameService };
}
