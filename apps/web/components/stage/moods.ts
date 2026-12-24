import type { Mood } from './store';

export interface Light {
  skyTop: string;
  skyLow: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  /** Sun or moon. */
  key: string;
  keyPower: number;
  keyAt: [number, number, number];
  ambient: string;
  ground: string;
  ambientPower: number;
  windows: number;
  fire: number;
  fireColor: string;
  stars: number;
  disc: number;
  exposure: number;
}

export const MOODS: Record<Mood, Light> = {
  dusk: {
    skyTop: '#1c2a38', skyLow: '#b0603a', fog: '#54463f', fogNear: 16, fogFar: 72,
    key: '#ff9a5c', keyPower: 2.4, keyAt: [-24, 11, -20], ambient: '#7f8fa6', ground: '#3a2c22', ambientPower: 1.5,
    windows: 4.2, fire: 1.1, fireColor: '#ff8a3d', stars: 0.25, disc: 0.5, exposure: 1.45,
  },
  night: {
    skyTop: '#050b14', skyLow: '#1d3340', fog: '#142530', fogNear: 9, fogFar: 52,
    key: '#9cc4e8', keyPower: 2.1, keyAt: [-12, 24, -22], ambient: '#4c6c8c', ground: '#10181a', ambientPower: 0.95,
    windows: 5, fire: 0.85, fireColor: '#ff8a3d', stars: 1, disc: 1, exposure: 1.5,
  },
  dawn: {
    skyTop: '#5b7086', skyLow: '#e0a592', fog: '#a98f88', fogNear: 10, fogFar: 62,
    key: '#ffc3a0', keyPower: 2.4, keyAt: [20, 19, 6], ambient: '#a9b4c6', ground: '#5a4a42', ambientPower: 1.25,
    windows: 1.2, fire: 0.2, fireColor: '#ff8a3d', stars: 0, disc: 0.6, exposure: 1.2,
  },
  day: {
    skyTop: '#7d8f98', skyLow: '#c9c8bb', fog: '#a9aca4', fogNear: 20, fogFar: 88,
    key: '#fff1d8', keyPower: 2.5, keyAt: [14, 26, 14], ambient: '#c3cdd0', ground: '#6b6250', ambientPower: 1.35,
    windows: 0.05, fire: 0.1, fireColor: '#ff8a3d', stars: 0, disc: 0, exposure: 0.95,
  },
  vote: {
    skyTop: '#2a2430', skyLow: '#a8472a', fog: '#4c302a', fogNear: 14, fogFar: 62,
    key: '#ff9a68', keyPower: 1.7, keyAt: [-22, 8, -14], ambient: '#97879a', ground: '#36231c', ambientPower: 1.25,
    windows: 4, fire: 1.7, fireColor: '#ff7a2d', stars: 0.15, disc: 0.4, exposure: 1.4,
  },
  execution: {
    skyTop: '#12181d', skyLow: '#4d5553', fog: '#2c3433', fogNear: 11, fogFar: 50,
    key: '#cfdde2', keyPower: 1.6, keyAt: [6, 22, 4], ambient: '#6b7c80', ground: '#1f2220', ambientPower: 0.9,
    windows: 1, fire: 1.2, fireColor: '#ff6a2a', stars: 0, disc: 0, exposure: 1.4,
  },
  villageWins: {
    skyTop: '#6d90a8', skyLow: '#ffd596', fog: '#cbb091', fogNear: 20, fogFar: 90,
    key: '#ffd9a0', keyPower: 3.1, keyAt: [20, 13, -18], ambient: '#c9cdc9', ground: '#7a6647', ambientPower: 1.3,
    windows: 0.4, fire: 0.3, fireColor: '#ff9a4d', stars: 0, disc: 0.8, exposure: 1.02,
  },
  witchesWin: {
    skyTop: '#04100c', skyLow: '#27543a', fog: '#16301f', fogNear: 9, fogFar: 50,
    key: '#8fe0a0', keyPower: 1.7, keyAt: [-8, 22, -18], ambient: '#47705a', ground: '#0d1a12', ambientPower: 0.95,
    windows: 3, fire: 1.05, fireColor: '#86e86a', stars: 0.8, disc: 1, exposure: 1.45,
  },
};
