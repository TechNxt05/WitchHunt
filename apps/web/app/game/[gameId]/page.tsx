'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { GameScreen } from '@/components/game/GameScreen';
import { useCountdown, useGame } from '@/components/game/useGame';
import { useDirectStage } from '@/components/stage/store';
import { SignIn, Waiting } from '@/components/ui';

const NIGHT = { mood: 'night' as const };

export default function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const { game, chat, status, connected, error, clockOffset, send, dismissError, retry } = useGame(gameId);
  const seconds = useCountdown(game?.phaseEndsAt, clockOffset);

  if (status === 'ready' && game) {
    return (
      <GameScreen
        key={game.gameId}
        game={game}
        chat={chat}
        seconds={seconds}
        connected={connected}
        error={error}
        send={send}
        dismissError={dismissError}
      />
    );
  }
  return <Threshold status={status} connected={connected} retry={retry} />;
}

/** Everything that can stand between a player and the match. */
function Threshold({ status, connected, retry }: { status: string; connected: boolean; retry: () => void }) {
  useDirectStage(NIGHT);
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
  return (
    <div className="grid min-h-dvh place-items-center px-4 text-center">
      <div className="slab rounded px-7 py-5">
        <Waiting>{connected ? 'Walking to the village' : 'Trying to reach the village'}</Waiting>
      </div>
    </div>
  );
}
