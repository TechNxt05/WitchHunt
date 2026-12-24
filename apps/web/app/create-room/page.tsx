'use client';

import type { PlayableModeId, RoomSettings } from '@witches/shared-types';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import { rememberChaos, settingsProblems } from '@/components/ChaosFields';
import { RoomSettingsFields, clampPlayers } from '@/components/RoomSettingsFields';
import { NameField, Notice, Page, PageTitle, VillagerPicker } from '@/components/ui';
import { createOrRefreshGuestSession, createRoom, getStoredPlayer } from '@/services/api';

const DEFAULTS: RoomSettings = {
  modeId: 'village',
  maxPlayers: 10,
  isPublic: false,
  communicationPreference: 'FACE_TO_FACE',
  discussionDurationSec: 120,
  votingDurationSec: 45,
  nightDurationSec: 45,
  allowSpectators: false,
  scene: 'VILLAGE',
};

function CreateRoomForm() {
  const router = useRouter();
  const wanted = useSearchParams().get('mode');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('moon');
  const [settings, setSettings] = useState<RoomSettings>(() =>
    clampPlayers({ ...DEFAULTS, modeId: (GAME_MODE_CATALOG.find((m) => m.playable && m.id === wanted)?.id ?? 'village') as PlayableModeId })
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const known = getStoredPlayer();
    if (!known) return;
    setName(known.displayName);
    setAvatar(known.avatar);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createOrRefreshGuestSession(name.trim(), avatar);
      const room = await createRoom(settings, name.trim(), avatar);
      rememberChaos(settings);
      router.push(`/lobby/${room.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The room could not be opened.');
      setBusy(false);
    }
  }

  return (
    <Page>
      <PageTitle lead="You will get a code to share. Everything here can be changed until the game starts.">Open a room</PageTitle>
      <form onSubmit={submit} className="slab space-y-8 rounded p-5 sm:p-8">
        <NameField value={name} onChange={setName} />
        <VillagerPicker value={avatar} onChange={setAvatar} />
        <hr className="border-bone/15" />
        <RoomSettingsFields value={settings} onChange={setSettings} />
        {error && <Notice>{error}</Notice>}
        <button type="submit" className="btn btn-ember w-full text-lg" disabled={busy || settingsProblems(settings).length > 0}>
          {busy ? 'Opening the room…' : 'Open the room'}
        </button>
      </form>
    </Page>
  );
}

export default function CreateRoomPage() {
  return (
    <Suspense>
      <CreateRoomForm />
    </Suspense>
  );
}
