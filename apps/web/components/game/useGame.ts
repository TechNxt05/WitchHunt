'use client';

import type { ChatMessageView, GameView } from '@witches/shared-types';
import { useCallback, useEffect, useState } from 'react';
import { getStoredToken } from '@/services/api';
import { getSocket, isSessionError, resetSocket } from '@/services/socket';

export type GameStatus = 'loading' | 'ready' | 'unavailable' | 'signed-out';

/** Keeps one game in step with the server, across reconnects. */
export function useGame(gameId: string) {
  const [game, setGame] = useState<GameView | null>(null);
  const [chat, setChat] = useState<ChatMessageView[]>([]);
  const [status, setStatus] = useState<GameStatus>('loading');
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!gameId) return;
    if (!getStoredToken()) {
      setStatus('signed-out');
      return;
    }
    setStatus((s) => (s === 'signed-out' ? 'loading' : s));
    const socket = getSocket();

    const show = (view: GameView) => {
      if (view.gameId !== gameId) return;
      setGame(view);
      setClockOffset(new Date(view.serverTime).getTime() - Date.now());
      setStatus('ready');
    };
    const showResult = (payload: { game?: GameView }) => payload.game && show(payload.game);
    const ask = () => socket.emit('game:request-state', { gameId });

    const handlers: Record<string, (...args: never[]) => void> = {
      connect: () => {
        setConnected(true);
        ask();
      },
      disconnect: () => setConnected(false),
      connect_error: (err: Error) => {
        setConnected(false);
        if (!isSessionError(err)) return;
        resetSocket();
        setStatus('signed-out');
      },
      'game:state-sync': (p: { game: GameView; chatHistory?: ChatMessageView[] }) => {
        show(p.game);
        setChat(p.chatHistory ?? []);
      },
      'game:unavailable': (p: { gameId: string }) => p.gameId === gameId && setStatus('unavailable'),
      'game:phase-changed': show,
      'game:state-updated': show,
      'game:finished': show,
      'player:reconnected': show,
      'game:action-result': showResult,
      'game:vote-update': showResult,
      'chat:message': (m: ChatMessageView) =>
        setChat((all) => (all.some((x) => x.id === m.id) ? all : [...all.slice(-199), m])),
      'server:error': (p: { message: string }) => setError(p.message),
    };
    for (const [event, fn] of Object.entries(handlers)) socket.on(event, fn as never);
    if (socket.connected) ask();
    const heartbeat = setInterval(() => socket.connected && socket.emit('player:heartbeat'), 15_000);

    return () => {
      clearInterval(heartbeat);
      for (const [event, fn] of Object.entries(handlers)) socket.off(event, fn as never);
    };
  }, [gameId, attempt]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(t);
  }, [error]);

  const send = useCallback((event: string, payload: Record<string, unknown>) => {
    getSocket().emit(event, { gameId, ...payload });
  }, [gameId]);

  return {
    game,
    chat,
    status,
    connected,
    error,
    clockOffset,
    send,
    dismissError: () => setError(null),
    retry: () => setAttempt((n) => n + 1),
  };
}

export function useCountdown(endsAt: string | null | undefined, offset: number): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!endsAt) {
      setLeft(null);
      return;
    }
    const tick = () =>
      setLeft(Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now() - offset) / 1000)));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [endsAt, offset]);
  return left;
}
