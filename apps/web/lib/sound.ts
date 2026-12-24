/**
 * Every sound is synthesised in the browser, so there is nothing to download or
 * license. Silent until the player switches it on.
 */
import type { Mood } from '@/components/stage/store';

const KEY = 'witches_sound';
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let wind: { gain: GainNode; filter: BiquadFilterNode } | null = null;

export const soundWanted = () => typeof window !== 'undefined' && localStorage.getItem(KEY) === 'on';

function noise(ac: AudioContext): AudioBufferSourceNode {
  const buffer = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
    data[i] = last * 9;
  }
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  return src;
}

export function setSound(on: boolean) {
  localStorage.setItem(KEY, on ? 'on' : 'off');
  if (!on) {
    master?.gain.setTargetAtTime(0, ctx!.currentTime, 0.2);
    return;
  }
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.value = 0.25;
    const sway = ctx.createOscillator();
    const depth = ctx.createGain();
    sway.frequency.value = 0.07;
    depth.gain.value = 140;
    sway.connect(depth).connect(filter.frequency);
    noise(ctx).connect(filter);
    const src = noise(ctx);
    src.connect(filter).connect(gain).connect(master);
    src.start();
    sway.start();
    wind = { gain, filter };
  }
  void ctx.resume();
  master!.gain.setTargetAtTime(0.55, ctx.currentTime, 0.4);
}

/** The chapel bell. A lower pitch tolls for a death. */
export function toll(times = 1, pitch = 220) {
  if (!ctx || !master || !soundWanted()) return;
  for (let n = 0; n < times; n++) {
    const start = ctx.currentTime + n * 1.5;
    [1, 2.02, 2.76, 4.1].forEach((ratio, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.frequency.value = pitch * ratio;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.16 / (i + 1), start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 3.4 / (i * 0.5 + 1));
      o.connect(g).connect(master!);
      o.start(start);
      o.stop(start + 3.5);
    });
  }
}

/** A keg going off next door. */
export function boom() {
  if (!ctx || !master || !soundWanted()) return;
  const t = ctx.currentTime;
  const src = noise(ctx);
  const low = ctx.createBiquadFilter();
  const g = ctx.createGain();
  low.type = 'lowpass';
  low.frequency.setValueAtTime(900, t);
  low.frequency.exponentialRampToValueAtTime(50, t + 1.6);
  g.gain.setValueAtTime(1.6, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
  src.connect(low).connect(g).connect(master);
  src.start(t);
  src.stop(t + 2.3);
}

/** Two voices sliding apart. */
export function wail() {
  if (!ctx || !master || !soundWanted()) return;
  const t = ctx.currentTime + 0.3;
  for (const [from, top, to] of [[420, 880, 300], [426, 905, 270]]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(top, t + 0.9);
    o.frequency.exponentialRampToValueAtTime(to, t + 3);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.13, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.1);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 3.2);
  }
}

export function soundForMood(mood: Mood) {
  if (!ctx || !wind || !soundWanted()) return;
  const stormy = mood === 'execution' || mood === 'witchesWin';
  const quiet = mood === 'day' || mood === 'villageWins';
  wind.gain.gain.setTargetAtTime(stormy ? 0.6 : quiet ? 0.12 : 0.32, ctx.currentTime, 1.2);
  if (mood === 'night') toll(2, 175);
  else if (mood === 'dawn') toll(1, 294);
  else if (mood === 'vote') toll(1, 233);
  else if (mood === 'execution') toll(3, 131);
}
