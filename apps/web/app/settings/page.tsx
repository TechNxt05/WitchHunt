'use client';

import { useEffect, useState } from 'react';
import { Check } from '@/components/RoomSettingsFields';
import { NameField, Notice, Page, PageTitle, VillagerPicker } from '@/components/ui';
import { readDisplay, saveDisplay, type QualityChoice } from '@/lib/quality';
import { setSound, soundWanted } from '@/lib/sound';
import { createOrRefreshGuestSession, getStoredPlayer, updateProfileApi } from '@/services/api';

const QUALITY: Array<[QualityChoice, string, string]> = [
  ['auto', 'Choose for me', 'Based on your device.'],
  ['full', 'Full 3D', 'Shadows and thick fog.'],
  ['light', 'Light 3D', 'Easier on phones.'],
  ['still', 'Still pictures', 'No 3D, saves battery.'],
];

export default function SettingsPage() {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('moon');
  const [quality, setQuality] = useState<QualityChoice>('auto');
  const [calm, setCalm] = useState(false);
  const [sound, setSoundOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const known = getStoredPlayer();
    if (known) {
      setName(known.displayName);
      setAvatar(known.avatar);
    }
    const display = readDisplay();
    setQuality(display.choice);
    setCalm(display.reducedMotion);
    setSoundOn(soundWanted());
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      // An expired session is replaced rather than reported as a failure.
      if (getStoredPlayer()) {
        await updateProfileApi(name.trim(), avatar).catch(() => createOrRefreshGuestSession(name.trim(), avatar));
      } else {
        await createOrRefreshGuestSession(name.trim(), avatar);
      }
      setNote('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <PageTitle>Settings</PageTitle>
      <form onSubmit={save} className="slab space-y-6 rounded p-5 sm:p-8">
        <NameField value={name} onChange={setName} />
        <VillagerPicker value={avatar} onChange={setAvatar} />
        {error && <Notice>{error}</Notice>}
        <div className="flex items-center gap-4">
          <button type="submit" className="btn btn-ember" disabled={busy}>{busy ? 'Saving…' : 'Save name and villager'}</button>
          <span role="status" className="text-witch">{note}</span>
        </div>
      </form>
      <section className="mt-12 space-y-6">
        <div>
          <h2 className="font-display text-3xl">This device</h2>
          <p className="text-bone-dim">These change right away.</p>
        </div>
        <div role="radiogroup" aria-label="Scene quality" className="grid gap-2 sm:grid-cols-4">
          {QUALITY.map(([id, label, hint]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={quality === id}
              className="choice p-3"
              onClick={() => {
                setQuality(id);
                saveDisplay(id, calm);
              }}
            >
              <span className="block font-bold">{label}</span>
              <span className="hint block">{hint}</span>
            </button>
          ))}
        </div>
        <Check
          label="Reduce motion"
          hint="Shows still pictures and removes animation. Your system setting is followed too."
          checked={calm}
          onChange={(on) => {
            setCalm(on);
            saveDisplay(quality, on);
          }}
        />
        <Check
          label="Sound"
          hint="Wind, and the chapel bell when the hour changes."
          checked={sound}
          onChange={(on) => {
            setSoundOn(on);
            setSound(on);
          }}
        />
      </section>
    </Page>
  );
}
