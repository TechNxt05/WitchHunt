'use client';

import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import type { ActionType } from '@witches/shared-types';
import { BookOpen, House, ScrollText, Table2, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ActionBar } from '@/components/game/ActionBar';
import { direct } from '@/components/game/direct';
import { Drawer, type DrawerTab } from '@/components/game/Drawer';
import { Pictured, phaseNews } from '@/components/game/Moments';
import { Results } from '@/components/game/Results';
import { OwnRole } from '@/components/game/RoleCard';
import { useCountdown, useGame } from '@/components/game/useGame';
import { useDirectStage } from '@/components/stage/store';
import { Modal, Notice, SignIn, Waiting } from '@/components/ui';
import { clock } from '@/lib/roles';
import { useScenePreference } from '@/lib/scene';
import { setSound, soundWanted } from '@/lib/sound';

const newKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const HEADLINE: Record<string, (round: number) => string> = {
  NIGHT: (n) => `Night ${n}`,
  DAWN: () => 'Dawn',
  DISCUSSION: (n) => `Day ${n}`,
  VOTING: () => 'The vote',
  EXECUTION: () => 'The gallows',
  GAME_OVER: () => 'The end',
};

export default function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const { game, chat, status, connected, error, clockOffset, send, dismissError, retry } = useGame(gameId);
  const seconds = useCountdown(game?.phaseEndsAt, clockOffset);
  const [place, setPlace] = useScenePreference(game?.scene ?? 'VILLAGE');

  const [roleOpen, setRoleOpen] = useState(false);
  const [tab, setTab] = useState<DrawerTab | null>(null);
  const [lastTab, setLastTab] = useState<DrawerTab>('events');
  const [sound, setSoundOn] = useState(false);
  const [seenChat, setSeenChat] = useState<number | null>(null);
  const [seenResults, setSeenResults] = useState<string[]>([]);
  // Picks belong to one phase, so live updates never wipe them and old ones never leak forward.
  const phaseKey = game ? `${game.phase}:${game.roundNumber}${game.revoteCandidates ? ':again' : ''}` : '';
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [chosenAction, setChosenAction] = useState<Record<string, ActionType>>({});

  useEffect(() => setSoundOn(soundWanted()), []);

  const self = game?.self ?? null;
  const over = game?.phase === 'GAME_OVER';

  // Deal the card once, at the start of the match.
  const shouldDeal = Boolean(self) && !over;
  useEffect(() => {
    if (!shouldDeal) return;
    const key = `witches_dealt_${gameId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    setRoleOpen(true);
  }, [shouldDeal, gameId]);

  // Death deals a second card, once the village has had its look at the body.
  const spirit = self?.spirit ?? null;
  useEffect(() => {
    if (!spirit || over) return;
    const key = `witches_risen_${gameId}`;
    if (sessionStorage.getItem(key)) return;
    const timer = setTimeout(() => {
      sessionStorage.setItem(key, '1');
      setRoleOpen(true);
    }, 6000);
    return () => clearTimeout(timer);
  }, [spirit, over, gameId]);

  useEffect(() => {
    if (tab === 'chat' || seenChat === null) setSeenChat(chat.length);
  }, [chat.length, tab, seenChat]);

  const action =
    self?.availableActions.find((a) => a.actionType === chosenAction[phaseKey]) ?? self?.availableActions[0] ?? null;
  const pickKey = `${phaseKey}:${action?.actionType ?? 'VOTE'}`;
  const submitted = action ? action.alreadySubmittedTargetId : (self?.currentVoteTargetId ?? null);

  const choice = useMemo(() => {
    const selectable = action
      ? action.eligibleTargetIds
      : self?.canVote
        ? (game?.revoteCandidates ?? (game?.players ?? []).filter((p) => p.isAlive).map((p) => p.playerId))
        : [];
    const picked = picks[pickKey] ?? submitted;
    return {
      action,
      selectable,
      selectedId: picked && selectable.includes(picked) ? picked : null,
      onSelect: (id: string) => setPicks((all) => ({ ...all, [pickKey]: id })),
    };
  }, [action, game?.players, game?.revoteCandidates, pickKey, picks, self?.canVote, submitted]);

  useDirectStage(
    useMemo(
      () =>
        game
          ? direct(game, place, { selectable: choice.selectable, selectedId: choice.selectedId, onSelect: choice.onSelect })
          : { mood: 'night' as const },
      [choice, game, place]
    )
  );

  if (status === 'signed-out') {
    return (
      <div className="px-4 py-10">
        <SignIn title="Your session has ended" note="Say who you are to come back in." action="Come back in" onDone={retry} />
      </div>
    );
  }
  if (status === 'unavailable') {
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="slab max-w-lg rounded p-7 text-center">
          <h1 className="font-display text-3xl">This game is not open to you</h1>
          <p className="mb-5 mt-2 text-bone-dim">
            It may have ended, or you may not have a seat in it. If someone sent you a room code, join with that instead.
          </p>
          <Link href="/join" className="btn btn-ember">Join with a code</Link>
        </div>
      </div>
    );
  }
  if (!game) {
    return (
      <div className="grid min-h-dvh place-items-center px-4 text-center">
        <div className="slab rounded px-7 py-5">
          <Waiting>{connected ? 'Walking to the village' : 'Trying to reach the village'}</Waiting>
        </div>
      </div>
    );
  }

  const mode = GAME_MODE_CATALOG.find((m) => m.id === game.modeId);
  const news = phaseNews(game);
  // When the game opens by day, the morning after night 1 is day 2.
  const opensByDay = game.publicEvents[0]?.phase === 'DISCUSSION';
  const lastNight = game.roundNumber - (opensByDay && game.phase !== 'NIGHT' && game.phase !== 'DAWN' ? 1 : 0);
  const secret = self?.privateResults
    .filter((r) => !seenResults.includes(r.id) && (r.nightNumber >= lastNight || game.roundNumber === 1))
    .at(-1);
  const unread = seenChat !== null && chat.length > seenChat;
  const openTab = (t: DrawerTab) => {
    setTab(t);
    setLastTab(t);
  };

  return (
    <div className="over-stage fixed inset-0 flex flex-col">
      <header className="relative bg-gradient-to-b from-soot-950/85 to-transparent p-3 sm:p-4">
        <div className="min-w-0" aria-live="polite">
          <div className="flex min-h-11 items-center gap-2.5 whitespace-nowrap sm:gap-3">
            <h1 key={phaseKey} className="rise font-display text-2xl leading-none sm:text-5xl">
              {(HEADLINE[game.phase] ?? HEADLINE.NIGHT)(game.roundNumber)}
            </h1>
            {seconds !== null && (
              <span
                aria-hidden
                className={`font-caps text-xl tabular-nums leading-none sm:text-4xl ${seconds <= 10 ? 'text-blood' : 'text-ember'}`}
              >
                {clock(seconds)}
              </span>
            )}
          </div>
          {!over && news.lines.map((line) => (
            <p key={line} className="mt-1.5 max-w-[34rem] text-[16px] leading-snug sm:text-lg">{line}</p>
          ))}
        </div>
        <div className="touch absolute right-3 top-3 flex gap-1.5 sm:right-4 sm:top-4">
          {self && !over && (
            <button type="button" className="btn btn-line px-2.5 sm:px-3" onClick={() => setRoleOpen(true)}>
              <BookOpen className="h-5 w-5" aria-hidden />
              <span className="max-sm:sr-only">{spirit ? 'My card' : 'My role'}</span>
            </button>
          )}
          <button type="button" className="btn btn-line px-2.5 sm:px-3" onClick={() => setPlace(place === 'TABLE' ? 'VILLAGE' : 'TABLE')}>
            {place === 'TABLE' ? <House className="h-5 w-5" aria-hidden /> : <Table2 className="h-5 w-5" aria-hidden />}
            <span className="max-sm:sr-only">{place === 'TABLE' ? 'See the village' : 'Sit at the table'}</span>
          </button>
          <button
            type="button"
            className="btn btn-line px-2.5 sm:px-3"
            aria-pressed={sound}
            aria-label="Sound"
            onClick={() => {
              setSound(!sound);
              setSoundOn(!sound);
            }}
          >
            {sound ? <Volume2 className="h-5 w-5" aria-hidden /> : <VolumeX className="h-5 w-5" aria-hidden />}
          </button>
          <button type="button" className="btn btn-line relative px-2.5 sm:px-3" aria-expanded={tab !== null} onClick={() => (tab ? setTab(null) : openTab(unread ? 'chat' : lastTab))}>
            <ScrollText className="h-5 w-5" aria-hidden />
            <span className="max-sm:sr-only">Journal</span>
            {unread && <span className="rounded bg-ember px-1.5 text-[13px] text-[#1d0f06] max-sm:absolute max-sm:-bottom-2 max-sm:right-0">New</span>}
          </button>
        </div>
      </header>

      <div className="space-y-2 px-3 sm:max-w-md sm:px-4">
        {!connected && <Notice>The connection dropped. Reconnecting; your seat is kept.</Notice>}
        {error && <Notice onDismiss={dismissError}>{error}</Notice>}
        {!over && <Pictured events={news.pictured} />}
        {secret && !roleOpen && !over && game.phase !== 'EXECUTION' && (
          <div className="panel paper rise rounded p-4" role="status">
            <p className="font-display text-xl">Only you can see this</p>
            <p className="leading-snug">{secret.message}</p>
            <button type="button" className="link mt-2" onClick={() => setSeenResults((s) => [...s, ...self!.privateResults.map((r) => r.id)])}>
              Put it away
            </button>
          </div>
        )}
      </div>

      {over && game.result ? (
        <div className="grid min-h-0 flex-1 place-items-center px-3 pb-4">
          <Results game={game} />
        </div>
      ) : (
        <div className={`mt-auto w-full sm:px-4 sm:pb-4 ${tab ? 'sm:pr-[25rem]' : ''}`}>
          <div className="mx-auto max-w-4xl">
            <ActionBar
              game={game}
              choice={choice}
              onPickAction={(a) => setChosenAction((all) => ({ ...all, [phaseKey]: a }))}
              onAct={(actionType, targetPlayerId) => send('game:submit-action', { actionType, targetPlayerId, idempotencyKey: newKey() })}
              onVote={(targetPlayerId) => send('game:submit-vote', { targetPlayerId, idempotencyKey: newKey() })}
            />
          </div>
        </div>
      )}

      {tab && <Drawer game={game} chat={chat} tab={tab} onTab={openTab} onClose={() => setTab(null)} send={send} />}
      {self && (
        <Modal open={roleOpen} onClose={() => setRoleOpen(false)} label={`Your role in ${mode?.name ?? 'this game'}`}>
          <OwnRole game={game as Extract<typeof game, { self: object }>} onClose={() => setRoleOpen(false)} />
        </Modal>
      )}
    </div>
  );
}
