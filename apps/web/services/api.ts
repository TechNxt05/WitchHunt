import type {
  AdminDashboardView,
  GameModeMetadata,
  PlayerProfileView,
  RoleDefinition,
  RoleId,
  RoomSettings,
  RoomView,
} from '@witches/shared-types';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
/** Fired when a request gets no answer, so the banner can look into it. */
export const SERVER_TROUBLE = 'witches:server-trouble';
const TOKEN_KEY = 'witches_session_token';
const PLAYER_KEY = 'witches_player_info';

export interface StoredClientPlayer {
  userId: string;
  displayName: string;
  avatar: string;
  role: 'PLAYER' | 'ADMIN';
  isGuest: boolean;
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredPlayer(): StoredClientPlayer | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(PLAYER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredClientPlayer;
  } catch {
    return null;
  }
}

export function saveSession(token: string, player: StoredClientPlayer) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(PLAYER_KEY, JSON.stringify(player));
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  }).catch(() => {
    window.dispatchEvent(new Event(SERVER_TROUBLE));
    throw new Error('The game server cannot be reached. Check your connection and try again.');
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export async function createOrRefreshGuestSession(
  displayName: string,
  avatar = 'moon'
): Promise<{ token: string; player: StoredClientPlayer }> {
  const res = await apiFetch<{ token: string; player: StoredClientPlayer }>(
    '/api/auth/guest',
    {
      method: 'POST',
      body: JSON.stringify({ displayName, avatar }),
    }
  );
  saveSession(res.token, res.player);
  return res;
}

export async function fetchCurrentPlayer(): Promise<StoredClientPlayer | null> {
  try {
    const res = await apiFetch<{ player: StoredClientPlayer }>('/api/auth/me');
    if (res.player && typeof window !== 'undefined') {
      localStorage.setItem(PLAYER_KEY, JSON.stringify(res.player));
    }
    return res.player;
  } catch {
    return null;
  }
}

export async function fetchModes(): Promise<{
  modes: GameModeMetadata[];
  roles: Record<RoleId, RoleDefinition>;
}> {
  return apiFetch('/api/modes');
}

export async function createRoom(
  settings: RoomSettings,
  displayName?: string,
  avatar?: string
): Promise<RoomView> {
  const res = await apiFetch<{ room: RoomView }>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ settings, displayName, avatar }),
  });
  return res.room;
}

export async function fetchRoom(code: string): Promise<RoomView> {
  const res = await apiFetch<{ room: RoomView }>(`/api/rooms/${encodeURIComponent(code)}`);
  return res.room;
}

export async function fetchPublicRooms(): Promise<RoomView[]> {
  const res = await apiFetch<{ rooms: RoomView[] }>('/api/rooms');
  return res.rooms;
}

export async function joinRoomApi(
  roomCode: string,
  displayName?: string,
  avatar?: string,
  asSpectator = false
): Promise<RoomView> {
  const res = await apiFetch<{ room: RoomView }>(
    `/api/rooms/${encodeURIComponent(roomCode)}/join`,
    {
      method: 'POST',
      body: JSON.stringify({ roomCode, displayName, avatar, asSpectator }),
    }
  );
  return res.room;
}

export async function fetchProfile(): Promise<PlayerProfileView> {
  const res = await apiFetch<{ profile: PlayerProfileView }>('/api/profile');
  return res.profile;
}

export async function updateProfileApi(
  displayName: string,
  avatar: string
): Promise<StoredClientPlayer> {
  const res = await apiFetch<{ player: StoredClientPlayer }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify({ displayName, avatar }),
  });
  if (typeof window !== 'undefined') {
    localStorage.setItem(PLAYER_KEY, JSON.stringify(res.player));
  }
  return res.player;
}

export async function reportPlayerApi(
  reportedPlayerId: string,
  reason: string,
  gameId: string
): Promise<void> {
  await apiFetch('/api/reports', {
    method: 'POST',
    body: JSON.stringify({ reportedPlayerId, reason, gameId }),
  });
}

export async function fetchAdminDashboard(adminKey: string): Promise<AdminDashboardView> {
  const res = await apiFetch<{ dashboard: AdminDashboardView }>('/api/admin/dashboard', {
    headers: { 'x-admin-key': adminKey },
  });
  return res.dashboard;
}
