'use client';

import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import { DEFAULT_CHAOS } from '@witches/game-modes/chaos-rules';
import type { PlayableModeId, RoomSettings, SceneId } from '@witches/shared-types';

import { ChaosFields } from './ChaosFields';

const MODES = GAME_MODE_CATALOG.filter((m) => m.playable);
const PLACES: Array<[SceneId, string, string]> = [
  ['VILLAGE', 'Village square', '/art/village-night.webp'],
  ['TABLE', 'Tavern table', '/art/table-night.webp'],
];
const TALK: Array<[RoomSettings['communicationPreference'], string, string]> = [
  ['FACE_TO_FACE', 'In one room', 'Talk out loud.'],
  ['EXTERNAL_VOICE', 'On a call', 'Discord, Meet, WhatsApp.'],
  ['INTEGRATED_TEXT', 'Text chat', 'Type in the game.'],
];

export function clampPlayers(s: RoomSettings): RoomSettings {
  const mode = MODES.find((m) => m.id === s.modeId)!;
  return {
    ...s,
    ...(s.modeId === 'chaos' && !s.chaos ? { chaos: DEFAULT_CHAOS } : {}),
    maxPlayers: Math.min(mode.maxPlayers, Math.max(mode.minPlayers, s.maxPlayers)),
  };
}

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (n: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between font-bold">
        {label}
        <output className="font-medium text-ember">{value} {unit}</output>
      </span>
      <input type="range" className="mt-1 h-8 w-full accent-[#f0823f]" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function RoomSettingsFields({ value, onChange }: { value: RoomSettings; onChange: (s: RoomSettings) => void }) {
  const set = (patch: Partial<RoomSettings>) => onChange(clampPlayers({ ...value, ...patch }));
  const mode = MODES.find((m) => m.id === value.modeId)!;
  return (
    <div className="space-y-7">
      <fieldset data-guide="mode">
        <legend className="label">Mode</legend>
        <div role="radiogroup" aria-label="Mode" className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={m.id === value.modeId} onClick={() => set({ modeId: m.id as PlayableModeId })} className="choice p-3">
              <span className="block font-display text-xl">{m.name}</span>
              <span className="hint block">{m.minPlayers} to {m.maxPlayers} players, {m.id === 'chaos' ? 'your choice of roles' : `${m.roles.length} roles`}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">Where you gather</legend>
        <div role="radiogroup" aria-label="Where you gather" className="grid grid-cols-2 gap-2">
          {PLACES.map(([id, name, art]) => (
            <button key={id} type="button" role="radio" aria-checked={(value.scene ?? 'VILLAGE') === id} onClick={() => set({ scene: id })} className="choice overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={art} alt="" className="aspect-video w-full object-cover" />
              <span className="block px-3 py-2 font-bold">{name}</span>
            </button>
          ))}
        </div>
        <p className="hint mt-2">Anyone can switch their own view during the game.</p>
      </fieldset>
      <fieldset data-guide="talk">
        <legend className="label">How you talk</legend>
        <div role="radiogroup" aria-label="How you talk" className="grid gap-2 sm:grid-cols-3">
          {TALK.map(([id, name, hint]) => (
            <button key={id} type="button" role="radio" aria-checked={value.communicationPreference === id} onClick={() => set({ communicationPreference: id })} className="choice p-3">
              <span className="block font-bold">{name}</span>
              <span className="hint block">{hint}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Slider label="Seats" value={value.maxPlayers} min={mode.minPlayers} max={mode.maxPlayers} step={1} unit="players" onChange={(n) => set({ maxPlayers: n })} />
        <Slider label="Discussion" value={value.discussionDurationSec} min={30} max={600} step={15} unit="seconds" onChange={(n) => set({ discussionDurationSec: n })} />
        <Slider label="Voting" value={value.votingDurationSec} min={15} max={180} step={5} unit="seconds" onChange={(n) => set({ votingDurationSec: n })} />
        <Slider label="Night" value={value.nightDurationSec} min={15} max={180} step={5} unit="seconds" onChange={(n) => set({ nightDurationSec: n })} />
      </div>
      {value.modeId === 'chaos' && <ChaosFields value={value} onChange={set} />}
      <div className="space-y-2">
        <Check label="List this room publicly" hint="Anyone can find it and join." checked={value.isPublic} onChange={(isPublic) => set({ isPublic })} />
        <Check label="Allow onlookers" hint="They watch without a role and never see secrets." checked={value.allowSpectators} onChange={(allowSpectators) => set({ allowSpectators })} />
      </div>
    </div>
  );
}

export function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (b: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[#f0823f]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="leading-snug">
        <span className="font-bold">{label}</span>
        {hint && <span className="hint block">{hint}</span>}
      </span>
    </label>
  );
}
