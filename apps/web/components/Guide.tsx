'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface GuideStep {
  /** Matches a `data-guide` attribute. Left out, the box sits in the middle. */
  at?: string;
  title: string;
  text: string;
  /** What Next presses for you when this step asks you to do something. */
  press?: string;
  /** True once you have done it. The guide then moves on by itself. */
  until?: () => boolean;
  nextLabel?: string;
}

interface Box { top: number; left: number; width: number; height: number }

const GAP = 14;
const EDGE = 12;
const find = (at?: string) => (at ? document.querySelector<HTMLElement>(`[data-guide="${at}"]`) : null);
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

/** Next to the target on whichever side has room; over its lower edge when none has. */
function place(target: Box | null, w: number, h: number): { top: number; left: number } {
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (!target) return { top: Math.max(EDGE, (H - h) / 2), left: (W - w) / 2 };
  const left = clamp(target.left + target.width / 2 - w / 2, EDGE, W - w - EDGE);
  const top = clamp(target.top + target.height / 2 - h / 2, EDGE, H - h - EDGE);
  const below = target.top + target.height + GAP;
  if (below + h + EDGE <= H) return { top: below, left };
  if (target.top - GAP - h >= EDGE) return { top: target.top - GAP - h, left };
  if (target.left - GAP - w >= EDGE) return { top, left: target.left - GAP - w };
  if (target.left + target.width + GAP + w + EDGE <= W) return { top, left: target.left + target.width + GAP };
  return { top: H - h - EDGE, left };
}

/**
 * Boxes that sit beside the control they describe. The page underneath stays
 * usable, so people learn by pressing the real thing.
 */
export function Guide({
  steps,
  index,
  onIndex,
  onSkip,
  skipLabel,
  dim = true,
}: {
  steps: GuideStep[];
  index: number;
  /** Called with `steps.length` after the last step. */
  onIndex: (i: number) => void;
  onSkip: () => void;
  skipLabel: string;
  dim?: boolean;
}) {
  const step = steps[index];
  const box = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [spot, setSpot] = useState<{ target: Box | null; top: number; left: number } | null>(null);
  const [covered, setCovered] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const latest = useRef({ step, index, onIndex });
  latest.current = { step, index, onIndex };

  useLayoutEffect(() => {
    let last = '';
    let moved = false;
    const look = () => {
      const now = latest.current;
      if (!now.step) return;
      // An open dialog has its own instructions and blocks everything behind it.
      const dialog = Boolean(document.querySelector('dialog[open]'));
      setCovered(dialog);
      if (dialog) return;
      if (now.step.until?.()) {
        if (!moved) {
          moved = true;
          now.onIndex(now.index + 1);
        }
        return;
      }
      const el = box.current;
      if (!el) return;
      const r = find(now.step.at)?.getBoundingClientRect();
      const target = r && r.width ? { top: r.top, left: r.left, width: r.width, height: r.height } : null;
      const at = place(target, el.offsetWidth, el.offsetHeight);
      const key = JSON.stringify([target, at]);
      if (key === last) return;
      last = key;
      setSpot({ target, ...at });
    };
    const el = find(latest.current.step?.at);
    const r = el?.getBoundingClientRect();
    if (el && r && (r.top < 0 || r.bottom > window.innerHeight)) el.scrollIntoView({ block: 'center' });
    look();
    const id = setInterval(look, 120);
    window.addEventListener('resize', look);
    window.addEventListener('scroll', look, true);
    return () => {
      clearInterval(id);
      window.removeEventListener('resize', look);
      window.removeEventListener('scroll', look, true);
    };
  }, [index]);

  // Keyboard users who press Next stay on Next; nobody else has their focus taken.
  const pressed = useRef(false);
  useEffect(() => {
    if (pressed.current) next.current?.focus({ preventScroll: true });
    pressed.current = false;
  }, [index, covered]);

  if (!mounted || !step || covered) return null;
  const goOn = () => {
    pressed.current = true;
    const button = step.press && !step.until?.() ? document.querySelector<HTMLElement>(step.press) : null;
    if (button) button.click();
    else onIndex(index + 1);
  };

  return createPortal(
    <>
      {spot?.target && (
        <div
          aria-hidden
          className="guide-ring"
          data-dim={dim || undefined}
          style={{ top: spot.target.top - 5, left: spot.target.left - 5, width: spot.target.width + 10, height: spot.target.height + 10 }}
        />
      )}
      {spot && !spot.target && dim && <div aria-hidden className="pointer-events-none fixed inset-0 z-40 bg-soot-950/45" />}
      <div
        ref={box}
        role="region"
        aria-label="Guide"
        className="guide-box paper"
        style={{ top: spot?.top ?? 0, left: spot?.left ?? 0, visibility: spot ? 'visible' : 'hidden' }}
      >
        <div aria-live="polite">
          <p className="font-display text-2xl leading-tight">{step.title}</p>
          <p className="mt-1 leading-snug">{step.text}</p>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button ref={next} type="button" className="btn btn-ink px-6" onClick={goOn}>
            {step.nextLabel ?? 'Next'}
          </button>
          {(steps.length === 1 || index < steps.length - 1) && (
            <button type="button" className="link min-h-11" onClick={onSkip}>{skipLabel}</button>
          )}
          {steps.length > 1 && <span className="ml-auto text-[15px] text-ink-soft">{index + 1} of {steps.length}</span>}
        </div>
      </div>
    </>,
    document.body
  );
}

const SEEN = 'witches_guides_seen';
const ALL = 'all';
const seen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[];
  } catch {
    return [];
  }
};
export const guideSeen = (name: string) => seen().some((s) => s === name || s === ALL);
export const markGuideSeen = (name: string) => localStorage.setItem(SEEN, JSON.stringify([...new Set([...seen(), name])]));
export const hideAllGuides = () => markGuideSeen(ALL);

/** A tour that opens by itself the first time, with a button to see it again. */
export function Tour({ name, steps, className = '' }: { name: string; steps: GuideStep[]; className?: string }) {
  const [index, setIndex] = useState<number | null>(null);
  useEffect(() => {
    if (guideSeen(name)) return;
    const t = setTimeout(() => setIndex(0), 900);
    return () => clearTimeout(t);
  }, [name]);
  return (
    <>
      <button type="button" className={`link min-h-11 ${className}`} onClick={() => setIndex(0)}>Show me around</button>
      {index !== null && (
        <Guide
          steps={steps}
          index={index}
          skipLabel="Skip the tour"
          onIndex={(i) => {
            if (i < steps.length) return setIndex(i);
            markGuideSeen(name);
            setIndex(null);
          }}
          onSkip={() => {
            hideAllGuides();
            setIndex(null);
          }}
        />
      )}
    </>
  );
}
