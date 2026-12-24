'use client';

import { Check, Loader2, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL, SERVER_TROUBLE } from '@/services/api';

type State = 'quiet' | 'connecting' | 'waking' | 'down' | 'up';

const SHOW_AFTER = 500;
const WAKING_AFTER = 4_000;
const DOWN_AFTER = 120_000;
const RECHECK_AFTER = 5 * 60_000;

/** Free servers sleep. This says so, instead of leaving people to guess. */
export function ServerBanner() {
  const pathname = usePathname();
  const [state, setState] = useState<State>('quiet');
  const run = useRef(0);
  const busy = useRef(false);
  const lastOk = useRef(0);

  const connect = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const mine = ++run.current;
    const current = () => run.current === mine;
    const began = Date.now();
    let shown = false;
    const timers = ([[SHOW_AFTER, 'connecting'], [WAKING_AFTER, 'waking'], [DOWN_AFTER, 'down']] as Array<[number, State]>).map(
      ([after, next]) =>
        setTimeout(() => {
          shown = true;
          setState(next);
        }, after)
    );
    const stop = () => timers.forEach(clearTimeout);

    while (current()) {
      const ok = await fetch(`${API_URL}/health`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).then(
        (r) => r.ok,
        () => false
      );
      if (!current()) break;
      if (ok) {
        lastOk.current = Date.now();
        busy.current = false;
        stop();
        setState(shown ? 'up' : 'quiet');
        return;
      }
      await new Promise((r) => setTimeout(r, Date.now() - began > DOWN_AFTER ? 10_000 : 2_500));
    }
    stop();
  }, []);

  useEffect(() => {
    void connect();
    const again = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastOk.current > RECHECK_AFTER) void connect();
    };
    const now = () => void connect();
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', now);
    window.addEventListener(SERVER_TROUBLE, now);
    return () => {
      run.current++;
      busy.current = false;
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', now);
      window.removeEventListener(SERVER_TROUBLE, now);
    };
  }, [connect]);

  useEffect(() => {
    if (state !== 'up') return;
    const t = setTimeout(() => setState('quiet'), 2_500);
    return () => clearTimeout(t);
  }, [state]);

  // A match reports its own connection, and the practice round needs no server.
  const elsewhere = pathname.startsWith('/game/') || pathname.startsWith('/studio') || pathname === '/demo';
  if (state === 'quiet' || elsewhere) return null;

  return (
    <div
      role="status"
      data-state={state}
      className={`sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 px-4 py-2 text-center leading-snug ${
        state === 'up' ? 'bg-[#1f3a24] text-[#d9f2d4]' : state === 'down' ? 'bg-[#5a1a12] text-[#ffe0d6]' : 'bg-[#3a2413] text-bone'
      }`}
    >
      <span className="inline-flex items-center gap-2.5">
        {state === 'up' ? (
          <Check className="h-5 w-5 shrink-0" aria-hidden />
        ) : state === 'down' ? (
          <WifiOff className="h-5 w-5 shrink-0" aria-hidden />
        ) : (
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-ember" aria-hidden />
        )}
        {state === 'up' && 'Connected. The village is awake.'}
        {state === 'connecting' && 'Connecting to the game server…'}
        {state === 'waking' && 'Waking the game server. It sleeps when nobody plays, so this can take a minute.'}
        {state === 'down' && 'The game server is not answering. We keep trying. Check your connection too.'}
      </span>
      {(state === 'waking' || state === 'down') && (
        <Link href="/demo" className="link">Try a practice round meanwhile</Link>
      )}
    </div>
  );
}
