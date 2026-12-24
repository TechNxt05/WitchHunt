import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import { ROLES } from '@witches/game-modes/roles';
import type { Metadata } from 'next';
import Link from 'next/link';
import { RolePaper } from '@/components/game/RoleCard';
import { Page, PageTitle } from '@/components/ui';
import type { CardId } from '@/lib/roles';

export const metadata: Metadata = { title: 'Rules' };

export default function RulesPage() {
  const modes = GAME_MODE_CATALOG.filter((m) => m.playable);
  return (
    <Page wide>
      <PageTitle lead="Most of you are villagers. A few are witches, and they know each other. The village wins when every witch is dead. The witches win when they are as many as everyone else.">
        How to play
      </PageTitle>
      <p className="-mt-4 mb-9"><Link href="/demo" className="btn btn-ember">Learn by playing a practice round</Link></p>
      <div className="grid gap-x-12 gap-y-8 text-lg md:grid-cols-2">
        <section>
          <h2 className="font-display text-3xl">Each round</h2>
          <ol className="mt-2 list-decimal space-y-2 pl-6 marker:text-ember">
            <li><strong>Night.</strong> The witches choose a victim together. If they cannot agree, nobody dies. Players with a gift use it.</li>
            <li><strong>Dawn.</strong> The game says who died. It does not say what they were.</li>
            <li><strong>Day.</strong> Everyone alive talks and argues.</li>
            <li><strong>Vote.</strong> Pick one person or abstain. Votes are secret until the count, then everyone sees them.</li>
            <li><strong>Gallows.</strong> The person with the most votes dies. A tie spares everyone. Night falls again.</li>
          </ol>
        </section>
        <section>
          <h2 className="font-display text-3xl">Good manners</h2>
          <ul className="mt-2 list-disc space-y-2 pl-6 marker:text-ember">
            <li>Never show your screen. Say what you like about your role, true or not.</li>
            <li>The dead do not talk to the living. They have their own chat, and in Afterlife they have their own turn.</li>
            <li>Roles stay hidden until the game ends, even after someone dies. The exceptions are the Hunter and the Powder-Maker, whose last act gives them away, and Chaos games that show roles.</li>
            <li>If you lose your connection, open the page again. Your seat is kept.</li>
          </ul>
        </section>
      </div>
      <section className="mt-14">
        <h2 className="font-display text-3xl">Rules for each mode</h2>
        <ul className="mt-3 divide-y divide-bone/15 border-y border-bone/15">
          {modes.map((m) => (
            <li key={m.id} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-4">
              <Link href={`/rules/${m.id}`} className="link font-display text-2xl font-normal">{m.name}</Link>
              <span className="text-bone-dim">{m.minPlayers} to {m.maxPlayers} players. {m.id === 'chaos' ? 'Any role from any mode' : m.roles.map((r) => ROLES[r].name).join(', ')}.</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-14">
        <h2 className="mb-5 font-display text-3xl">Every role</h2>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {([...Object.keys(ROLES), 'angel', 'demon'] as CardId[]).map((id) => (
            <li key={id}><RolePaper role={id} /></li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
