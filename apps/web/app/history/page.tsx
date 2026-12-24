'use client';

import type { PlayerProfileView } from '@witches/shared-types';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MatchList } from '@/components/MatchList';
import { Notice, Page, PageTitle, Waiting } from '@/components/ui';
import { fetchProfile, getStoredToken } from '@/services/api';

export default function HistoryPage() {
  const [matches, setMatches] = useState<PlayerProfileView['recentMatches'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getStoredToken()) {
      setMatches([]);
      return;
    }
    fetchProfile()
      .then((p) => setMatches(p.recentMatches))
      .catch((e: Error) => (/reached/.test(e.message) ? setError(e.message) : setMatches([])));
  }, []);

  return (
    <Page>
      <PageTitle lead={<Link href="/profile" className="link">Back to your profile</Link>}>Your games</PageTitle>
      {error ? <Notice>{error}</Notice> : matches ? <MatchList matches={matches} /> : <Waiting>Reading the parish book</Waiting>}
    </Page>
  );
}
