'use client';

import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import type { PlayerProfileView } from '@witches/shared-types';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MatchList } from '@/components/MatchList';
import { Page, PageTitle, VillagerFace, Waiting } from '@/components/ui';
import { fetchProfile, getStoredToken } from '@/services/api';

const share = (won: number, of: number) => (of ? `${Math.round((won / of) * 100)}%` : 'none yet');

export default function ProfilePage() {
  const [profile, setProfile] = useState<PlayerProfileView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'new' | string>('loading');

  useEffect(() => {
    if (!getStoredToken()) {
      setState('new');
      return;
    }
    fetchProfile()
      .then((p) => {
        setProfile(p);
        setState('ready');
      })
      .catch((e: Error) => setState(/reached/.test(e.message) ? e.message : 'new'));
  }, []);

  if (!profile) {
    return (
      <Page>
        {state === 'loading' ? (
          <Waiting>Finding your records</Waiting>
        ) : (
          <>
            <PageTitle lead={state === 'new' ? 'Pick a name and a villager, and your games will be counted here.' : state}>Nobody knows you here yet</PageTitle>
            <Link href="/settings" className="btn btn-ember">Choose your villager</Link>
          </>
        )}
      </Page>
    );
  }

  const rows: Array<[string, string, string]> = [
    ['All games', `${profile.wins} won of ${profile.matchesPlayed}`, share(profile.wins, profile.matchesPlayed)],
    ['For the village', `${profile.villageWins} won of ${profile.villageGames}`, share(profile.villageWins, profile.villageGames)],
    ['For the coven', `${profile.witchWins} won of ${profile.witchGames}`, share(profile.witchWins, profile.witchGames)],
  ];
  return (
    <Page>
      <header className="mb-9 flex items-end gap-5">
        <VillagerFace avatar={profile.avatar} className="h-28 w-28 sm:h-36 sm:w-36" />
        <div className="min-w-0">
          <h1 className="break-words font-display text-4xl leading-tight sm:text-5xl">{profile.displayName}</h1>
          <p className="text-bone-dim">
            {profile.favoriteMode ? `Plays ${GAME_MODE_CATALOG.find((m) => m.id === profile.favoriteMode)?.name} most.` : 'No finished games yet.'}{' '}
            <Link href="/settings" className="link text-bone">Change name or villager</Link>
          </p>
        </div>
      </header>
      <table className="w-full text-left text-lg">
        <tbody>
          {rows.map(([name, count, rate]) => (
            <tr key={name} className="border-t border-bone/15 last:border-b">
              <th scope="row" className="py-3 font-bold">{name}</th>
              <td className="py-3 text-bone-dim">{count}</td>
              <td className="py-3 text-right font-display text-2xl text-ember">{rate}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-12 flex items-baseline justify-between">
        <h2 className="font-display text-3xl">Latest games</h2>
        <Link href="/history" className="link">See all</Link>
      </div>
      <MatchList matches={profile.recentMatches.slice(0, 5)} />
    </Page>
  );
}
