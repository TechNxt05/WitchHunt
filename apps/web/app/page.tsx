'use client';

import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import { ROLES } from '@witches/game-modes/roles';
import type { RoleId } from '@witches/shared-types';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useDirectStage, type CastMember, type Mood } from '@/components/stage/store';
import { roleArt } from '@/lib/roles';
import { VILLAGERS } from '@/lib/villagers';

const HOURS: Mood[] = ['dusk', 'night', 'dawn', 'day'];
const CAST: CastMember[] = VILLAGERS.slice(0, 7).map((v) => ({ id: v.id, name: v.name, model: v.model, pose: 'idle' }));

const ROUND = [
  ['night', 'Night', 'Everyone looks down at their own screen. The witches agree on a victim. Anyone with a gift uses it.'],
  ['dawn', 'Dawn', 'The village wakes and counts its people. Someone may be missing.'],
  ['day', 'Day', 'You talk. Who was quiet? Who is too sure? Lie as well as you can.'],
  ['vote', 'The vote', 'Everyone votes in secret, then the count is read out. The most accused goes to the gallows. A tie spares everyone.'],
] as const;

export default function HomePage() {
  const [hour, setHour] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.documentElement.hasAttribute('data-calm')) setHour((h) => (h + 1) % HOURS.length);
    }, 14_000);
    return () => clearInterval(id);
  }, []);
  const mood = HOURS[hour];
  useDirectStage(
    useMemo(
      () => ({ mood, cast: CAST.map((c) => ({ ...c, pose: mood === 'night' ? ('lantern' as const) : ('idle' as const) })) }),
      [mood]
    )
  );

  return (
    <div>
      <section className="flex min-h-[calc(100dvh-4rem)] flex-col justify-end bg-[radial-gradient(60rem_34rem_at_0%_82%,rgb(11_14_14/0.88),transparent_72%),linear-gradient(to_top,#0b0e0e,transparent_45%)] px-5 pb-12 sm:px-10 sm:pb-16">
        <div className="rise max-w-xl">
          <h1 className="font-display text-[clamp(3.2rem,9vw,5.8rem)] leading-[0.92]">Trust no one after dark</h1>
          <p className="mt-4 max-w-[46ch] text-xl leading-snug">
            A village mystery for 6 to 16 friends. Some of you are witches. Find them before the village is empty.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/play" className="btn btn-ember px-7 text-lg">Start a village</Link>
            <Link href="/join" className="btn btn-line px-7 text-lg">Join with a code</Link>
            <Link href="/demo" className="btn btn-line px-7 text-lg">Practice first</Link>
          </div>
        </div>
      </section>

      <div className="bg-soot-950 px-5 pb-24 pt-14 sm:px-10">
        <div className="mx-auto max-w-6xl space-y-24">
          <section>
            <h2 className="max-w-xl font-display text-4xl leading-tight sm:text-5xl">Everyone plays on their own phone or laptop</h2>
            <p className="mt-3 max-w-[60ch] text-lg text-bone-dim">
              Sit in one room, or call each other. The game deals secret roles, keeps the time and counts the votes, so nobody has to
              sit out and run it. It is free and needs no account.
            </p>
            <ol className="mt-9 grid gap-x-5 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
              {ROUND.map(([art, name, text]) => (
                <li key={name}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/art/village-${art}.webp`} alt="" loading="lazy" className="aspect-[4/3] w-full rounded object-cover" />
                  <h3 className="mt-3 font-display text-2xl">{name}</h3>
                  <p className="text-bone-dim">{text}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="grid items-center gap-8 lg:grid-cols-[1.35fr_1fr]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/table-gathering.webp" alt="Players seated around a candlelit tavern table with face-down cards" loading="lazy" className="w-full rounded" />
            <div>
              <h2 className="font-display text-4xl leading-tight">Meet in the square or at the table</h2>
              <p className="mt-3 text-lg text-bone-dim">
                Play out in the village with the bonfire and the gallows, or inside the tavern around a candlelit table. Swap between them
                whenever you like. The rules stay the same.
              </p>
            </div>
          </section>

          <section>
            <h2 className="font-display text-4xl leading-tight sm:text-5xl">Fifteen secrets to keep</h2>
            <ul className="scroll-x -mx-5 mt-7 flex snap-x gap-4 px-5 pb-2 sm:-mx-10 sm:px-10">
              {(Object.keys(ROLES) as RoleId[]).map((id) => (
                <li key={id} className="w-44 shrink-0 snap-start">
                  <div className={`rounded ${ROLES[id].faction === 'WITCH' ? 'bg-[#1b2a1e]' : 'bg-[#33241a]'}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={roleArt(id)} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" />
                  </div>
                  <h3 className="mt-2 font-display text-2xl">{ROLES[id].name}</h3>
                  <p className="leading-snug text-bone-dim">{ROLES[id].summary}</p>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="font-display text-4xl leading-tight sm:text-5xl">Six ways to play</h2>
            <div className="mt-6 divide-y divide-bone/15 border-y border-bone/15">
              {GAME_MODE_CATALOG.filter((m) => m.playable).map((m) => (
                <div key={m.id} className="grid gap-x-8 gap-y-2 py-6 md:grid-cols-[15rem_1fr_auto] md:items-center">
                  <h3 className="font-display text-3xl">{m.name}</h3>
                  <p className="text-bone-dim">
                    <span className="text-bone">{m.minPlayers} to {m.maxPlayers} players.</span> {m.description}
                  </p>
                  <Link href={`/create-room?mode=${m.id}`} className="btn btn-line justify-self-start">Play {m.name}</Link>
                </div>
              ))}
            </div>
          </section>

          <footer className="flex flex-wrap gap-x-6 gap-y-2 text-bone-dim">
            <Link href="/rules" className="link">Read the rules</Link>
            <Link href="/credits" className="link">Art and font credits</Link>
          </footer>
        </div>
      </div>
    </div>
  );
}
