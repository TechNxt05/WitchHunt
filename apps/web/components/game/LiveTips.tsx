'use client';

import type { GameView } from '@witches/shared-types';
import { useEffect, useState } from 'react';
import { Guide, guideSeen, hideAllGuides, markGuideSeen, type GuideStep } from '@/components/Guide';

/** One short note for this moment, or none. It may only use what this player can see. */
function tipFor(game: GameView): { name: string; step: GuideStep } | null {
  const self = game.self;
  if (!self) return null;
  const nextLabel = 'Got it';
  if (self.spirit) {
    return {
      name: 'tip-spirit',
      step: { at: 'turn', title: 'You still have a part to play', text: 'When night falls, vote here with the others who died on your side. Do not talk to the living.', nextLabel },
    };
  }
  if (!self.isAlive) {
    return {
      name: 'tip-dead',
      step: { at: 'journal', title: 'You are dead', text: 'Keep watching, but say nothing to the living. The dead have their own chat in here.', nextLabel },
    };
  }
  if (game.phase === 'NIGHT') {
    return self.availableActions.length
      ? {
          name: 'tip-act',
          step: { at: 'turn', title: 'It is your move', text: 'Pick someone, then press the button to confirm. You can change your mind until the clock runs out.', nextLabel },
        }
      : {
          name: 'tip-sleep',
          step: { at: 'turn', title: 'You sleep tonight', text: 'There is nothing for you to do. Keep looking at your screen, so nobody can tell.', nextLabel },
        };
  }
  if (game.phase === 'DISCUSSION') {
    return {
      name: 'tip-talk',
      step: {
        at: 'journal',
        title: 'Now talk',
        text:
          game.communicationPreference === 'INTEGRATED_TEXT'
            ? 'The village chat is in the Journal, with past votes and your private notes.'
            : 'Argue out loud. The Journal keeps every vote, and has room for private notes.',
        nextLabel,
      },
    };
  }
  if (game.phase === 'VOTING' && self.canVote) {
    return {
      name: 'tip-vote',
      step: { at: 'turn', title: 'Choose who hangs', text: 'Pick a person and confirm, or abstain. The most votes loses, and a tie spares everyone.', nextLabel },
    };
  }
  return null;
}

/** Each note shows once per device, never blocks the game, and leaves with its phase. */
export function LiveTips({ game, busy }: { game: GameView; busy: boolean }) {
  const tip = tipFor(game);
  const name = tip?.name ?? null;
  const [showing, setShowing] = useState<string | null>(null);

  useEffect(() => {
    setShowing(null);
    if (!name || guideSeen(name)) return;
    const t = setTimeout(() => {
      markGuideSeen(name);
      setShowing(name);
    }, 1200);
    return () => clearTimeout(t);
  }, [name]);

  if (!tip || busy || showing !== tip.name) return null;
  return (
    <Guide
      steps={[tip.step]}
      index={0}
      dim={false}
      skipLabel="Hide all tips"
      onIndex={() => setShowing(null)}
      onSkip={() => {
        hideAllGuides();
        setShowing(null);
      }}
    />
  );
}
