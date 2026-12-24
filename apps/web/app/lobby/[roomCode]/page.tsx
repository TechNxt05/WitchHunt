'use client';

import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import type { GameView, RoomSettings, RoomView } from '@witches/shared-types';
import { Check as Tick, Copy, Lock, LockOpen } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { chaosProblems } from '@witches/game-modes/chaos-rules';
import { ChaosSummary, Problems, rememberChaos, settingsProblems } from '@/components/ChaosFields';
import { Tour, type GuideStep } from '@/components/Guide';
import { RoomSettingsFields } from '@/components/RoomSettingsFields';
import { useDirectStage } from '@/components/stage/store';
import { Modal, Notice, SignIn, VillagerFace, Waiting } from '@/components/ui';
import { villagerFor } from '@/lib/villagers';
import { getStoredPlayer, getStoredToken } from '@/services/api';
import { getSocket, isSessionError, resetSocket } from '@/services/socket';

const HOST_TOUR: GuideStep[] = [
  { at: 'invite', title: 'Bring your friends in', text: 'Copy the link and send it, or read the code out loud. They open the site and choose Join with a code.' },
  { at: 'people', title: 'Watch them arrive', text: 'Everyone who joins shows up here and in the scene. Each friend presses I am ready.' },
  { at: 'start', title: 'Start the game', text: 'This lights up once enough people are here and all of them are ready. The line above it says what is missing.', nextLabel: 'Got it' },
];
const GUEST_TOUR: GuideStep[] = [
  { at: 'people', title: 'You are in', text: 'These are the people you will play with. Trust them while you can.' },
  { at: 'start', title: 'Say when you are ready', text: 'The host can only start once everyone has pressed this. Your secret role is dealt right after.', nextLabel: 'Got it' },
];

export default function LobbyPage() {
  const router = useRouter();
  const roomCode = (useParams<{ roomCode: string }>().roomCode ?? '').toUpperCase();
  const [selfId, setSelfId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [connected, setConnected] = useState(true);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<RoomSettings | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const player = getStoredPlayer();
    if (!player || !getStoredToken()) {
      setSignedOut(true);
      return;
    }
    setSelfId(player.userId);
    setSignedOut(false);
    const socket = getSocket();
    // Joining again is harmless and puts us back in the room after any dropout.
    const join = () => socket.emit('room:join', { roomCode });
    const enter = (view: GameView) => view.roomCode === roomCode && router.replace(`/game/${view.gameId}`);

    const handlers: Record<string, (...args: never[]) => void> = {
      connect: () => {
        setConnected(true);
        join();
      },
      disconnect: () => setConnected(false),
      connect_error: (err: Error) => {
        setConnected(false);
        if (!isSessionError(err)) return;
        resetSocket();
        setSignedOut(true);
      },
      'room:updated': (r: RoomView) => {
        if (r.code !== roomCode) return;
        setRoom(r);
        setError(null);
      },
      'room:kicked': (p: { roomCode?: string }) => {
        if (!p?.roomCode || p.roomCode === roomCode) setRemoved(true);
      },
      'game:started': enter,
      'player:reconnected': (view: GameView) => view.phase !== 'GAME_OVER' && enter(view),
      'server:error': (p: { message: string }) => setError(p.message),
    };
    for (const [event, fn] of Object.entries(handlers)) socket.on(event, fn as never);
    if (socket.connected) join();
    const heartbeat = setInterval(() => socket.connected && socket.emit('player:heartbeat'), 15_000);
    return () => {
      clearInterval(heartbeat);
      for (const [event, fn] of Object.entries(handlers)) socket.off(event, fn as never);
    };
  }, [roomCode, router, attempt]);

  const seated = useMemo(() => room?.members.filter((m) => !m.isSpectator) ?? [], [room]);
  useDirectStage(
    useMemo(
      () => ({
        place: room?.settings.scene ?? 'VILLAGE',
        mood: 'dusk' as const,
        view: seated.length ? ('circle' as const) : ('vista' as const),
        selfId,
        cast: seated.map((m) => ({
          id: m.playerId,
          name: m.displayName,
          model: villagerFor(m.avatar).model,
          pose: 'idle' as const,
          away: !m.isConnected,
          status: m.isReady || m.isHost ? 'Ready' : undefined,
        })),
      }),
      [room?.settings.scene, seated, selfId]
    )
  );

  if (signedOut) {
    return (
      <div className="px-4 py-10">
        <SignIn title={`Join room ${roomCode}`} note="Say who you are and step into the square." action="Step into the square" onDone={() => setAttempt((n) => n + 1)} />
      </div>
    );
  }

  const me = room?.members.find((m) => m.playerId === selfId);
  if (removed || !room || !me) {
    const stuck = removed || error;
    return (
      <div className="grid min-h-[70dvh] place-items-center px-4">
        <div className="slab max-w-md rounded p-7 text-center">
          {stuck ? (
            <>
              <h1 className="font-display text-3xl">{removed ? 'The host sent you away' : 'You cannot enter this room'}</h1>
              {!removed && <p className="mt-2 text-bone-dim">{error}</p>}
              <Link href="/join" className="btn btn-ember mt-5">Find another village</Link>
            </>
          ) : (
            <Waiting>{connected ? 'Walking to the square' : 'Trying to reach the village'}</Waiting>
          )}
        </div>
      </div>
    );
  }

  const emit = (event: string, extra: Record<string, unknown> = {}) => getSocket().emit(event, { roomCode, ...extra });
  const mode = GAME_MODE_CATALOG.find((m) => m.id === room.settings.modeId)!;
  const missing = mode.minPlayers - seated.length;
  const unready = seated.filter((m) => !m.isReady && !m.isHost);
  const watchers = room.members.filter((m) => m.isSpectator);
  const s = room.settings;
  const chaos = s.modeId === 'chaos' ? s.chaos : undefined;
  const problems = chaos && missing <= 0 ? chaosProblems(chaos, seated.length) : [];

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/join?code=${roomCode}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`Copying is blocked by your browser. Share the code ${roomCode} instead.`);
    }
  }

  return (
    <div className="over-stage flex min-h-[calc(100dvh-4rem)] flex-col justify-end gap-3 p-3 pt-[46dvh] sm:p-4 lg:flex-row lg:items-end lg:justify-between lg:pt-4">
      <section className="panel paper w-full rounded p-6 lg:max-w-xs" aria-label="Invite" data-guide="invite">
        <h1 className="font-display text-xl leading-tight">Send your friends this code</h1>
        <p className="my-1 select-all whitespace-nowrap font-caps text-[2.6rem] leading-none">{room.code}</p>
        <button type="button" className="btn btn-ink mt-3 w-full" onClick={copyInvite}>
          {copied ? <Tick className="h-5 w-5" aria-hidden /> : <Copy className="h-5 w-5" aria-hidden />}
          {copied ? 'Link copied' : 'Copy the link'}
        </button>
        <dl className="mt-4 space-y-0.5 leading-snug">
          <div><dt className="inline font-bold">Mode: </dt><dd className="inline">{mode.name}</dd></div>
          <div><dt className="inline font-bold">Times: </dt><dd className="inline">night {s.nightDurationSec}s, talk {s.discussionDurationSec}s, vote {s.votingDurationSec}s</dd></div>
          <div><dt className="inline font-bold">Talking: </dt><dd className="inline">{{ FACE_TO_FACE: 'in one room', EXTERNAL_VOICE: 'on a call', INTEGRATED_TEXT: 'text chat' }[s.communicationPreference]}</dd></div>
        </dl>
        {chaos && <ChaosSummary rules={chaos} />}
        {me.isHost ? (
          <button type="button" className="link mt-3" onClick={() => setDraft(s)}>Change the settings</button>
        ) : (
          <Link href={`/rules/${mode.id}`} target="_blank" className="link mt-3 inline-block">Read the rules</Link>
        )}
      </section>

      <section className="panel slab w-full rounded p-4 sm:p-5 lg:max-w-md" aria-label="Players">
        {!connected && <div className="mb-3"><Notice>The connection dropped. Reconnecting; your seat is kept.</Notice></div>}
        {error && <div className="mb-3"><Notice onDismiss={() => setError(null)}>{error}</Notice></div>}
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl">{seated.length} of {s.maxPlayers} here</h2>
          {me.isHost ? (
            <button type="button" className="btn btn-quiet" onClick={() => emit('room:lock', { isLocked: !room.isLocked })}>
              {room.isLocked ? <Lock className="h-4 w-4" aria-hidden /> : <LockOpen className="h-4 w-4" aria-hidden />}
              {room.isLocked ? 'Unlock the room' : 'Lock the room'}
            </button>
          ) : (
            room.isLocked && <span className="text-bone-dim">Locked</span>
          )}
        </div>
        <ul data-guide="people" className="my-3 max-h-[38dvh] divide-y divide-bone/10 overflow-y-auto">
          {seated.map((m) => (
            <li key={m.playerId} className="flex items-center gap-3 py-2">
              <VillagerFace avatar={m.avatar} className="h-11 w-11" />
              <div className="min-w-0 flex-1 leading-tight">
                <div className="truncate font-bold">{m.displayName}{m.playerId === selfId && ' (you)'}</div>
                <div className={`text-[15px] ${m.isHost || m.isReady ? 'text-witch' : 'text-bone-dim'}`}>
                  {!m.isConnected ? 'Away' : m.isHost ? 'Host' : m.isReady ? 'Ready' : 'Not ready'}
                </div>
              </div>
              {me.isHost && m.playerId !== selfId && (
                <div className="flex">
                  <button type="button" className="btn btn-quiet text-[15px]" onClick={() => emit('room:transfer-host', { targetPlayerId: m.playerId })} aria-label={`Make ${m.displayName} the host`}>Make host</button>
                  <button type="button" className="btn btn-quiet text-[15px]" onClick={() => emit('room:kick', { targetPlayerId: m.playerId })} aria-label={`Remove ${m.displayName}`}>Remove</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {watchers.length > 0 && <p className="hint mb-3">Watching: {watchers.map((w) => w.displayName).join(', ')}</p>}

        {problems.length > 0 && <div className="mb-3"><Problems list={problems} /></div>}
        <p role="status" className="mb-3 text-bone-dim">
          {missing > 0
            ? `${mode.name} needs ${missing} more ${missing === 1 ? 'player' : 'players'}.`
            : unready.length > 0
              ? `Waiting for ${unready.map((m) => m.displayName).join(', ')}.`
              : me.isHost
                ? 'Everyone is ready.'
                : 'Everyone is ready. The host can start.'}
        </p>
        <div className="flex flex-wrap gap-2" data-guide="start">
          {me.isSpectator ? (
            <button type="button" className="btn btn-ember flex-1" onClick={() => emit('room:join', { asSpectator: false })}>Take a seat</button>
          ) : me.isHost ? (
            <button type="button" className="btn btn-ember flex-1 text-lg" disabled={missing > 0 || unready.length > 0 || problems.length > 0} onClick={() => emit('game:start')}>{chaos?.startWith === 'DAY' ? 'Call the village together' : 'Let night fall'}</button>
          ) : (
            <button type="button" className={`btn flex-1 text-lg ${me.isReady ? 'btn-line' : 'btn-ember'}`} onClick={() => emit('room:ready', { isReady: !me.isReady })}>
              {me.isReady ? 'I need a moment' : 'I am ready'}
            </button>
          )}
          {!me.isSpectator && !me.isHost && s.allowSpectators && (
            <button type="button" className="btn btn-line" onClick={() => emit('room:join', { asSpectator: true })}>Just watch</button>
          )}
          <button
            type="button"
            className="btn btn-line"
            onClick={() => {
              emit('room:leave');
              router.push('/play');
            }}
          >
            Leave
          </button>
        </div>
        {!me.isSpectator && <Tour key={me.isHost ? 'host' : 'guest'} name={me.isHost ? 'host' : 'guest'} steps={me.isHost ? HOST_TOUR : GUEST_TOUR} className="mt-2 block" />}
      </section>

      <Modal open={draft !== null} onClose={() => setDraft(null)} label="Room settings" className="w-[min(94vw,46rem)]">
        {draft && (
          <form
            className="slab space-y-6 rounded p-5 sm:p-7"
            onSubmit={(e) => {
              e.preventDefault();
              emit('room:update-settings', { settings: draft });
              rememberChaos(draft);
              setDraft(null);
            }}
          >
            <h2 className="font-display text-3xl">Room settings</h2>
            <RoomSettingsFields value={draft} onChange={setDraft} />
            <div className="flex gap-3">
              <button type="submit" className="btn btn-ember flex-1" disabled={settingsProblems(draft).length > 0}>Save settings</button>
              <button type="button" className="btn btn-line" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
