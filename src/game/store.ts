import { useSyncExternalStore } from 'react';

export type Mode = 'gp' | 'trial' | 'drift';
export type Difficulty = 'rookie' | 'pro' | 'ace';
export type ThemeId = 'noon' | 'golden' | 'dusk';
export type Screen = 'loading' | 'menu' | 'racing' | 'paused' | 'results';

export interface Settings {
  mode: Mode; difficulty: Difficulty; theme: ThemeId; paint: number; laps: number;
  sfx: number; music: number; muted: boolean;
  camera: number; quality: number; // quality: -1 auto, 0 high, 1 med, 2 low
  assist: boolean; shake: boolean; autoGas: boolean;
}
export interface Records {
  bestLap: number | null;
  gp: Record<Difficulty, number>; // best finishing position, 0 = never finished
  trialMedal: number;
  driftBest: number; driftMedal: number;
  races: number;
}
export interface Standing { name: string; color: string; time: number | null; best: number | null; player: boolean; gap: string }
export interface Results {
  mode: Mode; title: string; subtitle: string; medal: number; // 0 none, 1 bronze, 2 silver, 3 gold
  standings: Standing[]; stats: [string, string][]; laps: number[]; unlocked: string[]; newRecord: boolean;
}

export const PAINTS = [
  { name: 'Abyss Blue', hex: 0x0d2da8, css: '#1a45d6', stars: 0 },
  { name: 'Lantern Red', hex: 0xb80a12, css: '#d81a20', stars: 0 },
  { name: 'Pearl White', hex: 0xdfe3e8, css: '#e9edf2', stars: 0 },
  { name: 'Bougainvillea', hex: 0xd0106e, css: '#ff2e9c', stars: 2 },
  { name: 'Jade Tide', hex: 0x05806a, css: '#0fb89a', stars: 4 },
  { name: 'Gold Road', hex: 0xc8930a, css: '#ffcf33', stars: 8 },
];

export function totalStars(r: Records) {
  const gp = (p: number) => (p >= 1 && p <= 3 ? 4 - p : 0);
  return gp(r.gp.rookie) + gp(r.gp.pro) + gp(r.gp.ace) + r.trialMedal + r.driftMedal;
}

const DEFAULT_SETTINGS: Settings = {
  mode: 'gp', difficulty: 'rookie', theme: 'noon', paint: 0, laps: 3,
  sfx: 0.8, music: 0.5, muted: false, camera: 0, quality: -1, assist: true, shake: true, autoGas: true,
};
const DEFAULT_RECORDS: Records = { bestLap: null, gp: { rookie: 0, pro: 0, ace: 0 }, trialMedal: 0, driftBest: 0, driftMedal: 0, races: 0 };

function load<T extends object>(key: string, def: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const v = JSON.parse(raw);
      if (v && typeof v === 'object') return { ...def, ...v };
    }
  } catch { /* storage blocked or corrupt */ }
  return { ...def };
}

export function persist(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
}

const initialRecords = load<Records>('goldroad.records', DEFAULT_RECORDS);
initialRecords.gp = { ...DEFAULT_RECORDS.gp, ...initialRecords.gp };
try { // carry over the best lap saved by the original game
  const old = parseFloat(localStorage.getItem('goldroad.best') || '');
  if (old > 0 && initialRecords.bestLap === null) initialRecords.bestLap = old;
} catch { /* ignore */ }

export interface UIState {
  screen: Screen; loadPct: number; loadLabel: string; error: string | null;
  settings: Settings; records: Records; results: Results | null; touch: boolean; runId: number;
}

let state: UIState = {
  screen: 'loading', loadPct: 0, loadLabel: 'Loading engine', error: null,
  settings: load<Settings>('goldroad.settings', DEFAULT_SETTINGS), records: initialRecords,
  results: null, touch: typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, runId: 0,
};
const listeners = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<UIState>) {
  state = { ...state, ...patch };
  if (patch.settings) persist('goldroad.settings', state.settings);
  if (patch.records) persist('goldroad.records', state.records);
  listeners.forEach((l) => l());
}
export function useUI(): UIState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getState);
}

export function fmt(t: number | null | undefined) {
  if (t === null || t === undefined || !isFinite(t)) return '—';
  const c = Math.round(t * 100);
  const m = Math.floor(c / 6000), s = (c % 6000) / 100;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}
