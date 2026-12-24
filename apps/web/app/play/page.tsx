import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Page, PageTitle } from '@/components/ui';
import { roleArt, type CardId } from '@/lib/roles';

export const metadata: Metadata = { title: 'Play' };

const FACE: Record<string, CardId> = { village: 'villager', awakening: 'priest', coven: 'hex-witch', afterlife: 'angel', 'enchanted-village': 'powder-maker', chaos: 'assassin' };

export default function PlayPage() {
  const ready = GAME_MODE_CATALOG.filter((m) => m.playable);
  return (
    <Page wide>
      <PageTitle lead={<>New to this? Play a <Link href="/demo" className="link text-bone">two-minute practice round</Link>, then start with The Village. If a friend sent you a code, <Link href="/join" className="link text-bone">join their room</Link>.</>}>
        Choose your village
      </PageTitle>
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {ready.map((m) => (
          <article key={m.id} className="paper flex flex-col rounded p-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={roleArt(FACE[m.id])} alt="" className="h-60 w-full rounded-sm bg-[#2b2019] object-cover object-top" />
            <h2 className="mt-4 font-display text-3xl leading-tight">{m.name}</h2>
            <p className="mt-1 font-bold">{m.minPlayers} to {m.maxPlayers} players, {m.estimatedDuration.replace('–', ' to ')}</p>
            <p className="mb-5 mt-2 leading-snug">{m.description}</p>
            <div className="mt-auto flex flex-wrap items-center gap-4">
              <Link href={`/create-room?mode=${m.id}`} className="btn btn-ink">Open a room</Link>
              <Link href={`/rules/${m.id}`} className="link">Read its rules</Link>
            </div>
          </article>
        ))}
      </div>
    </Page>
  );
}
