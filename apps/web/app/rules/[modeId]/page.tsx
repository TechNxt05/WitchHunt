import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RolePaper } from '@/components/game/RoleCard';
import { Page, PageTitle } from '@/components/ui';

/** What a mode adds to the usual round. */
const EXTRA: Record<string, { title: string; items: string[] }> = {
  afterlife: {
    title: 'After you die',
    items: [
      'Dead villagers become Angels. Dead witches become Demons. Each side has its own chat, and neither can write to the living.',
      'From the next night on, you act at night like everyone else, and the night waits for you.',
      'The Angels bless one living player together. That player survives a Witch attack that night. Each player can be blessed once per game.',
      'The Demons haunt one living player together. That ballot is not counted the next day, and the count shows whose it was. Nobody can be haunted two nights in a row.',
      'Only a Demon can haunt, so a haunted ballot tells the village that a Witch has died. Demons may prefer to do nothing.',
      'If your side ties, its power is wasted that night.',
      'Only the living count towards winning.',
    ],
  },
  'enchanted-village': {
    title: 'What happens first',
    items: [
      'The coven chooses a victim, or the Assassin strikes alone. There is only ever one attack a night.',
      'The Hallowed shrug off the coven’s attack, but not the Assassin’s.',
      'The Cat’s Friend survives their first death. By night it looks like a quiet dawn; at the gallows everyone sees the rope snap.',
      'The victim dies. If it was the Powder-Maker and the coven came for them, one Witch who chose them dies too.',
      'If the Banshee has died, everyone hears how many Witches are left.',
      'Only then does the game check for a winner. If the last Witch dies in the blast, the village wins.',
    ],
  },
  chaos: {
    title: 'What the host can change',
    items: [
      'How many of each role to deal. Villagers fill the other seats. Every role except the plain Witch can be dealt once.',
      'Whether the dead act as Angels and Demons.',
      'Whether a role is shown when its player dies.',
      'Whether votes are open or secret.',
      'Whether a tie spares everyone or goes to one more vote between the tied players.',
      'Whether the game opens by night or by day.',
      'There must be at least one Witch, and the coven can be at most a third of the players.',
      'Chaos games appear in your history but do not change your win rates.',
    ],
  },
};

type Props = { params: Promise<{ modeId: string }> };
const find = (id: string) => GAME_MODE_CATALOG.find((m) => m.id === id);

export function generateStaticParams() {
  return GAME_MODE_CATALOG.map((m) => ({ modeId: m.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `${find((await params).modeId)?.name ?? 'Unknown mode'} rules` };
}

export default async function ModeRulesPage({ params }: Props) {
  const mode = find((await params).modeId);
  if (!mode) notFound();
  return (
    <Page wide>
      <PageTitle lead={mode.description}>{mode.name}</PageTitle>
      {mode.playable ? (
        <>
          <p className="mb-6 text-lg">
            For {mode.minPlayers} to {mode.maxPlayers} players. A game takes about {mode.estimatedDuration.replace('–', ' to ')}. These are the roles
            that can be dealt. Rounds work as described in <Link href="/rules" className="link">how to play</Link>.
          </p>
          {EXTRA[mode.id] && (
            <section className="mb-10 max-w-[70ch]">
              <h2 className="font-display text-3xl">{EXTRA[mode.id].title}</h2>
              <ol className="mt-2 list-decimal space-y-2 pl-6 text-lg marker:text-ember">
                {EXTRA[mode.id].items.map((item) => <li key={item}>{item}</li>)}
              </ol>
            </section>
          )}
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[...mode.roles, ...(mode.id === 'afterlife' || mode.id === 'chaos' ? (['angel', 'demon'] as const) : [])].map((id) => <li key={id}><RolePaper role={id} /></li>)}
          </ul>
          <Link href={`/create-room?mode=${mode.id}`} className="btn btn-ember mt-10">Open a room</Link>
        </>
      ) : (
        <p className="text-lg">This mode is not open yet. <Link href="/play" className="link">See the modes you can play</Link>.</p>
      )}
    </Page>
  );
}
