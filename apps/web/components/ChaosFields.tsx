'use client';

import {
  CHAOS_PRESETS,
  CHAOS_ROLES,
  DEFAULT_CHAOS,
  chaosProblems,
  describeHouseRules,
  roleLimit,
} from '@witches/game-modes/chaos-rules';
import { ROLES } from '@witches/game-modes/roles';
import type { ChaosRules, RoleId, RoomSettings } from '@witches/shared-types';
import { Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FACTION, roleArt } from '@/lib/roles';
import { Check } from './RoomSettingsFields';

const KEY = 'witches_chaos_setup';
type Saved = Pick<RoomSettings, 'chaos' | 'discussionDurationSec' | 'votingDurationSec' | 'nightDurationSec'>;

export function rememberChaos(s: RoomSettings) {
  if (s.modeId !== 'chaos' || !s.chaos) return;
  const { chaos, discussionDurationSec, votingDurationSec, nightDurationSec } = s;
  localStorage.setItem(KEY, JSON.stringify({ chaos, discussionDurationSec, votingDurationSec, nightDurationSec }));
}

function lastChaos(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return saved?.chaos?.roles ? saved : null;
  } catch {
    return null;
  }
}

/** Why these settings cannot be saved yet, if they cannot. */
export const settingsProblems = (s: RoomSettings) =>
  s.modeId === 'chaos' ? chaosProblems(s.chaos ?? DEFAULT_CHAOS, s.maxPlayers) : [];

export function ChaosFields({ value, onChange }: { value: RoomSettings; onChange: (patch: Partial<RoomSettings>) => void }) {
  const rules = value.chaos ?? DEFAULT_CHAOS;
  const seats = value.maxPlayers;
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => setSaved(lastChaos()), []);
  const set = (patch: Partial<ChaosRules>) => onChange({ chaos: { ...rules, ...patch } });
  const chosen = CHAOS_ROLES.reduce((n, id) => n + (rules.roles[id] ?? 0), 0);
  const problems = settingsProblems(value);

  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="label">Start from</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {CHAOS_PRESETS.map((p) => (
            <button key={p.id} type="button" className="choice p-3" onClick={() => onChange(p.settings(seats))}>
              <span className="block font-bold">{p.name}</span>
              <span className="hint block">{p.hint}</span>
            </button>
          ))}
          {saved && (
            <button type="button" className="choice p-3" onClick={() => onChange(saved)}>
              <span className="block font-bold">Your last setup</span>
              <span className="hint block">Saved on this device.</span>
            </button>
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">Roles for {seats} seats</legend>
        {(['WITCH', 'VILLAGE'] as const).map((side) => (
          <div key={side} className="mb-4">
            <p className={`mb-1.5 font-bold ${FACTION[side].text}`}>{side === 'WITCH' ? 'The coven' : 'The village'}</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {CHAOS_ROLES.filter((id) => ROLES[id].faction === side).map((id) => (
                <RoleCount key={id} id={id} count={rules.roles[id] ?? 0} onChange={(n) => set({ roles: { ...rules.roles, [id]: n } })} />
              ))}
            </ul>
          </div>
        ))}
        <p className="hint" role="status">
          {chosen > seats ? `${chosen} roles chosen for ${seats} seats.` : `Villagers fill the other ${seats - chosen} seats.`}
        </p>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="label">House rules</legend>
        <Check label="Angels and Demons" hint="The dead keep playing: Angels shield the living, Demons steal votes." checked={rules.spirits} onChange={(spirits) => set({ spirits })} />
        <Check label="Show roles at death" hint="Everyone sees what a player was when they die." checked={rules.revealOnDeath} onChange={(revealOnDeath) => set({ revealOnDeath })} />
        <Check label="Open votes" hint="Everyone sees each vote as it is cast." checked={rules.openVotes} onChange={(openVotes) => set({ openVotes })} />
        <Check label="Vote again after a tie" hint="Once, between the tied players only. Otherwise a tie spares everyone." checked={rules.onTie === 'REVOTE'} onChange={(b) => set({ onTie: b ? 'REVOTE' : 'NOBODY' })} />
        <Check label="Open by day" hint="Talk and vote once before the first night." checked={rules.startWith === 'DAY'} onChange={(b) => set({ startWith: b ? 'DAY' : 'NIGHT' })} />
      </fieldset>

      <Problems list={problems} />
    </div>
  );
}

export function Problems({ list }: { list: string[] }) {
  return (
    <div role="status">
      {list.length > 0 && (
        <ul className="space-y-1 rounded border border-blood bg-[#3a120d] px-4 py-3 text-[#ffd9cf]">
          {list.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
    </div>
  );
}

function RoleCount({ id, count, onChange }: { id: RoleId; count: number; onChange: (n: number) => void }) {
  const { name, abilityDescription } = ROLES[id];
  const limit = roleLimit(id);
  return (
    <li className={`flex items-center gap-3 rounded border p-2 ${count ? 'border-ember/70 bg-soot-700' : 'border-bone/15'}`} title={abilityDescription}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={roleArt(id)} alt="" loading="lazy" className={`h-12 w-10 rounded-sm bg-soot-800 object-cover object-top ${count ? '' : 'opacity-60'}`} />
      <span className="min-w-0 flex-1 font-bold leading-tight">{name}</span>
      <button type="button" className="btn btn-quiet px-2.5" disabled={count === 0} onClick={() => onChange(count - 1)} aria-label={`One fewer ${name}`}>
        <Minus className="h-4 w-4" aria-hidden />
      </button>
      <output className="w-4 text-center font-bold tabular-nums" aria-label={`${name} count`}>{count}</output>
      <button type="button" className="btn btn-quiet px-2.5" disabled={count >= limit} onClick={() => onChange(count + 1)} aria-label={`One more ${name}`}>
        <Plus className="h-4 w-4" aria-hidden />
      </button>
    </li>
  );
}

/** What the host chose, for everyone about to press Ready. */
export function ChaosSummary({ rules }: { rules: ChaosRules }) {
  const dealt = CHAOS_ROLES.filter((id) => rules.roles[id]);
  return (
    <div className="mt-3 border-t border-ink/30 pt-3 leading-snug">
      <p>
        <strong>In play: </strong>
        {dealt.map((id) => ((rules.roles[id] ?? 0) > 1 ? `${rules.roles[id]} × ${ROLES[id].name}` : ROLES[id].name)).join(', ')}, and Villagers for everyone else.
      </p>
      <ul className="mt-2 list-disc space-y-0.5 pl-5">
        {describeHouseRules(rules).map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  );
}
