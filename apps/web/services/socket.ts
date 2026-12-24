'use client';

import { io, type Socket } from 'socket.io-client';
import { getStoredToken } from './api';

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL ?? 'http://localhost:4000';

let socketInstance: Socket | null = null;
let currentToken: string | null = null;

export function getSocket(): Socket {
  const token = getStoredToken();
  if (socketInstance && currentToken === token) {
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  if (socketInstance) {
    socketInstance.disconnect();
  }

  currentToken = token;
  socketInstance = io(SOCKET_URL, {
    auth: { token },
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  return socketInstance;
}

/** The server refused the token, so reconnecting with it can never work. */
export function isSessionError(err: Error): boolean {
  return /Authentication required|Invalid session token|Session user not found/.test(err.message);
}

export function resetSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
    currentToken = null;
  }
}
