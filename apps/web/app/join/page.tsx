'use client';

import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import type { RoomView } from '@witches/shared-types';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { NameField, Notice, Page, PageTitle, VillagerPicker } from '@/components/ui';
import { createOrRefreshGuestSession, fetchPublicRooms, getStoredPlayer, joinRoomApi } from '@/services/api';

/** Accepts "8k2p", "wch 8k2p" or "WCH-8K2P". */
function tidyCode(raw: string): string {
  const bare = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^WCH/, '');
  return `WCH-${bare}`;
}

function JoinForm() {
  const router = useRouter();
  const [code, setCode] = useState(useSearchParams().get('code')?.toUpperCase() ?? '');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('moon');
  const [rooms, setRooms] = useState<RoomView[] | null>(null);
  const [roomsError, setRoomsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setRoomsError(false);
    fetchPublicRooms().then(setRooms).catch(() => setRoomsError(true));
  }, []);

  useEffect(() => {
    const known = getStoredPlayer();
    if (known) {
      setName(known.displayName);
      setAvatar(known.avatar);
    }
    load();
  }, [load]);

  async function join(target: string, watch: boolean) {
    if (name.trim().length < 2) {
      setError('Tell us your name first. It needs at least 2 letters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createOrRefreshGuestSession(name.trim(), avatar);
      const room = await joinRoomApi(tidyCode(target), name.trim(), avatar, watch);
      router.push(room.activeGameId ? `/game/${room.activeGameId}` : `/lobby/${room.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'You could not join that room.');
      setBusy(false);
    }
  }

  return (
    <Page>
      <PageTitle>Join a village</PageTitle>
      <form
        className="slab space-y-7 rounded p-5 sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          void join(code, false);
        }}
      >
        <label className="block">
          <span className="label">Room code</span>
          <input className="field font-caps text-3xl tracking-wide" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="WCH-8K2P" maxLength={10} autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
        </label>
        <NameField value={name} onChange={setName} />
        <VillagerPicker value={avatar} onChange={setAvatar} />
        {error && <Notice>{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className="btn btn-ember flex-1 text-lg" disabled={busy}>{busy ? 'Walking there…' : 'Take a seat'}</button>
          <button type="button" className="btn btn-line" disabled={busy || !code} onClick={() => void join(code, true)}>Just watch</button>
        </div>
        <p className="hint">Watching only works if the host allows onlookers.</p>
      </form>

      <section className="mt-12">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-3xl">Open villages</h2>
          <button type="button" className="btn btn-quiet" onClick={load}>Refresh</button>
        </div>
        {roomsError ? (
          <p className="text-bone-dim">The list could not be loaded. Refresh to try again.</p>
        ) : rooms === null ? (
          <p className="text-bone-dim">Looking for villages…</p>
        ) : rooms.length === 0 ? (
          <p className="text-bone-dim">No public rooms right now. Open one yourself and tick “List this room publicly”.</p>
        ) : (
          <ul className="divide-y divide-bone/15 border-y border-bone/15">
            {rooms.map((r) => {
              const seated = r.members.filter((m) => !m.isSpectator).length;
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">{r.members.find((m) => m.isHost)?.displayName ?? 'Someone'}’s village</div>
                    <div className="text-bone-dim">
                      {GAME_MODE_CATALOG.find((m) => m.id === r.settings.modeId)?.name}, {seated} of {r.settings.maxPlayers} seats taken
                    </div>
                  </div>
                  {r.settings.allowSpectators && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void join(r.code, true)}>Watch</button>}
                  <button type="button" className="btn btn-line" disabled={busy || seated >= r.settings.maxPlayers} onClick={() => void join(r.code, false)}>
                    {seated >= r.settings.maxPlayers ? 'Full' : 'Join'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Page>
  );
}

export default function JoinPage() {
  return (
    <Suspense>
      <JoinForm />
    </Suspense>
  );
}
