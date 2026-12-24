'use client';

import { Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createOrRefreshGuestSession, getStoredPlayer } from '@/services/api';
import { useDirectStage, type Mood } from './stage/store';
import { villagerArt } from '@/lib/roles';
import { VILLAGERS, villagerFor } from '@/lib/villagers';

export function Notice({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <div role="alert" className="panel flex items-start justify-between gap-4 rounded border border-blood bg-[#3a120d] px-4 py-3 text-[#ffd9cf]">
      <span>{children}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="shrink-0 font-bold underline underline-offset-4">
          Dismiss
        </button>
      )}
    </div>
  );
}

export function Waiting({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="inline-flex items-center gap-2.5 text-lg">
      <Loader2 className="h-5 w-5 animate-spin text-ember" aria-hidden />
      {children}
    </p>
  );
}

/** Reading and form pages: the village stays visible at the edges. */
export function Page({ children, wide = false, mood = 'dusk' }: { children: ReactNode; wide?: boolean; mood?: Mood }) {
  useDirectStage(useMemo(() => ({ mood }), [mood]));
  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-gradient-to-b from-soot-950/55 via-soot-950/80 to-soot-950/90 px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
      <div className={`mx-auto ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>{children}</div>
    </div>
  );
}

export function PageTitle({ children, lead }: { children: ReactNode; lead?: ReactNode }) {
  return (
    <header className="mb-9">
      <h1 className="font-display text-4xl leading-tight sm:text-5xl">{children}</h1>
      {lead && <p className="mt-3 max-w-[62ch] text-lg text-bone-dim">{lead}</p>}
    </header>
  );
}

export function VillagerFace({ avatar, className = 'h-12 w-12', gone = false }: { avatar: string; className?: string; gone?: boolean }) {
  const v = villagerFor(avatar);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={villagerArt(v.model)}
      alt=""
      loading="lazy"
      className={`shrink-0 rounded bg-gradient-to-b from-soot-600 to-soot-800 object-cover ${gone ? 'opacity-45 grayscale' : ''} ${className}`}
    />
  );
}

export function VillagerPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <fieldset>
      <legend className="label">Your villager</legend>
      <div role="radiogroup" aria-label="Your villager" className="grid grid-cols-4 gap-2 sm:grid-cols-8">
        {VILLAGERS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="radio"
            aria-checked={villagerFor(value).id === v.id}
            onClick={() => onChange(v.id)}
            className="choice overflow-hidden pb-1.5 text-center"
          >
            <VillagerFace avatar={v.id} className="aspect-square w-full rounded-none" />
            <span className="mt-1.5 block truncate px-1 text-[13px] font-medium">{v.name}</span>
          </button>
        ))}
      </div>
      <p className="hint mt-2">Only a costume. It never hints at your secret role.</p>
    </fieldset>
  );
}

export function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="label">Your name</span>
      <input
        className="field"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Rowan"
        autoComplete="nickname"
        minLength={2}
        maxLength={24}
        pattern="[a-zA-Z0-9 _\-]+"
        title="Letters, numbers, spaces, dashes and underscores"
        required
      />
    </label>
  );
}

/** Name and villager, for anyone arriving without a working session. */
export function SignIn({ title, note, action, onDone }: { title: string; note: string; action: string; onDone: () => Promise<void> | void }) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('moon');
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
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="panel slab mx-auto w-full max-w-2xl space-y-6 rounded p-5 sm:p-7">
      <div>
        <h1 className="font-display text-3xl">{title}</h1>
        <p className="mt-1 text-bone-dim">{note}</p>
      </div>
      {error && <Notice>{error}</Notice>}
      <NameField value={name} onChange={setName} />
      <VillagerPicker value={avatar} onChange={setAvatar} />
      <button type="submit" className="btn btn-ember w-full" disabled={busy}>
        {busy ? 'One moment…' : action}
      </button>
    </form>
  );
}

/** A modal on the browser's own dialog, so focus and Escape behave. */
export function Modal({ open, onClose, label, children, className = '' }: { open: boolean; onClose: () => void; label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`m-auto max-h-[92dvh] max-w-[94vw] overflow-y-auto bg-transparent p-0 ${className}`}
    >
      {open && children}
    </dialog>
  );
}
