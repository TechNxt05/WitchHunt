'use client';

import type { ChatMessageView } from '@witches/shared-types';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Guide, type GuideStep } from '@/components/Guide';
import { GameScreen } from './GameScreen';
import { TALK, WITCH, nameOf, practiceView, yourLine, type PracticePhase, type PracticeState } from './practiceScript';

type Step = GuideStep & { phase: PracticePhase };
const has = (selector: string) => Boolean(document.querySelector(selector));
const PICKED = '[data-guide="turn"] [aria-pressed="true"]';
const CLOCK: Partial<Record<PracticePhase, number>> = { NIGHT: 45, DISCUSSION: 120, VOTING: 45 };

/** A match against pretend villagers, on the real screen, with a guide at your elbow. */
export function Practice() {
  const router = useRouter();
  const [state, setState] = useState<PracticeState>({ phase: 'NIGHT', investigated: null, vote: undefined });
  const [index, setIndex] = useState(0);
  const [mine, setMine] = useState<ChatMessageView[]>([]);
  const looked = useRef(false);
  const live = useRef(state);
  live.current = state;

  const game = useMemo(() => practiceView(state), [state]);
  const { investigated } = state;
  const caught = investigated === WITCH;

  const steps: Step[] = [
    {
      phase: 'NIGHT',
      title: 'A practice round',
      text: 'You and five pretend villagers. One of them is a Witch. This is the real game screen: follow the boxes, and press things yourself or press Next.',
      nextLabel: 'Start',
    },
    {
      phase: 'NIGHT',
      at: 'role',
      title: 'Look at your secret role',
      text: 'Open your card here and turn it over. In a real game, make sure nobody can see your screen.',
      press: '[data-guide="role"]',
      until: () => looked.current,
    },
    { phase: 'NIGHT', at: 'clock', title: 'The clock', text: 'Every part of a round is timed, and the game moves on by itself when time runs out. It stands still in this practice.' },
    {
      phase: 'NIGHT',
      at: 'turn',
      title: 'Night: use your gift',
      text: 'You are the Priest. Each night you learn whether one person is a Witch. Pick someone here, or touch them in the scene. Silas looks shifty.',
      press: `[data-seat="${WITCH}"]`,
      until: () => has(PICKED),
    },
    {
      phase: 'NIGHT',
      at: 'confirm',
      title: 'Confirm it',
      text: 'Nothing counts until you press this. Meanwhile the Witch is choosing someone to kill.',
      press: '[data-guide="confirm"]',
      until: () => live.current.investigated !== null,
    },
    { phase: 'DAWN', at: 'news', title: 'Dawn: who is missing?', text: 'The news is always up here. Hester died in the night. Nobody is told what role she had.' },
    {
      phase: 'DAWN',
      at: 'secret',
      title: 'Your secret',
      text: caught
        ? 'Only you can see this. Silas is a Witch! Now you must convince the others, without making yourself the next target.'
        : `Only you can see this. ${investigated ? nameOf(investigated) : 'That person'} is not a Witch, which leaves fewer suspects.`,
    },
    {
      phase: 'DISCUSSION',
      at: 'journal',
      title: 'Day: talk it over',
      text: 'Friends usually talk out loud. If you chose text chat, it is in the Journal. Open it.',
      press: '[data-guide="journal"]',
      until: () => has('[data-guide="drawer"]'),
    },
    {
      phase: 'DISCUSSION',
      at: 'drawer',
      title: 'The Journal',
      text: 'Chat, past votes, and notes that only you can read. Say something if you like. Close it when you are done.',
      press: '[aria-label="Close journal"]',
      until: () => !has('[data-guide="drawer"]'),
    },
    {
      phase: 'VOTING',
      at: 'turn',
      title: 'The vote',
      text: `Now everyone picks who should hang. Votes stay secret until the count. ${caught ? 'You know who did it.' : 'Silas was caught lying about goats.'}`,
      press: `[data-seat="${WITCH}"]`,
      until: () => has(PICKED),
    },
    {
      phase: 'VOTING',
      at: 'confirm',
      title: 'Cast your vote',
      text: 'The person with the most votes hangs. A tie spares everyone.',
      press: '[data-guide="confirm"]',
      until: () => live.current.vote !== undefined,
    },
    { phase: 'EXECUTION', at: 'news', title: 'The gallows', text: 'The village chose Silas. In a longer game night would fall again, and you would go on until one side wins.' },
    {
      phase: 'GAME_OVER',
      at: 'result',
      title: 'The village wins',
      text: 'Every Witch is dead, so all the roles are shown. The Witches would have won by becoming as many as the villagers. You are ready to play.',
      nextLabel: 'Finish',
    },
  ];

  const leave = useCallback(() => router.push('/play'), [router]);
  const go = (i: number) => {
    const next = steps[i];
    if (!next) return leave();
    setIndex(i);
    if (next.phase !== state.phase) setState((s) => ({ ...s, phase: next.phase }));
  };

  const send = useCallback((event: string, payload: Record<string, unknown>) => {
    const target = (payload.targetPlayerId as string | null) ?? null;
    if (event === 'game:submit-action') setState((s) => ({ ...s, investigated: target }));
    if (event === 'game:submit-vote') setState((s) => ({ ...s, vote: target }));
    if (event === 'chat:send') setMine((all) => [...all, yourLine(all.length, String(payload.content))]);
  }, []);
  const chat = useMemo(() => (state.phase === 'NIGHT' || state.phase === 'DAWN' ? [] : [...TALK, ...mine]), [state.phase, mine]);

  return (
    <>
      <GameScreen game={game} chat={chat} seconds={CLOCK[state.phase] ?? null} send={send} practice onCardClosed={() => (looked.current = true)} />
      <Guide steps={steps} index={index} onIndex={go} onSkip={leave} skipLabel="Skip demo" />
    </>
  );
}
