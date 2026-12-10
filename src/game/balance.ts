import { CHEM } from '../sim/thermo';
import { ECON } from './contracts';
import { BASE } from './equipment';

/**
 * Balance knobs (developer mode): MIDI Mix strips 5-8 tune game numbers live.
 * Values persist in localStorage until "lock in" (we copy them into the code).
 */
export interface BalanceParam {
  id: string;
  label: string;
  strip: number; // MIDI Mix strip 5..8
  ctl: 0 | 1 | 2 | 'fader'; // knob row or fader
  min: number;
  max: number;
  log?: boolean;
  fmt: (v: number) => string;
  get: () => number;
  set: (v: number) => void;
}

const eur = (v: number) => `€${v.toFixed(0)}`;

export const BALANCE: BalanceParam[] = [
  { id: 'feed', label: 'Feed price', strip: 5, ctl: 0, min: 20, max: 200, fmt: (v) => `${eur(v)}/mol`, get: () => ECON.feed, set: (v) => (ECON.feed = v) },
  { id: 'price', label: 'Product price', strip: 5, ctl: 1, min: 20, max: 400, fmt: (v) => `${eur(v)}/mol`, get: () => ECON.price, set: (v) => (ECON.price = v) },
  { id: 'start', label: 'Start money (on restart)', strip: 5, ctl: 2, min: 50, max: 1000, fmt: eur, get: () => ECON.startMoney, set: (v) => (ECON.startMoney = v) },
  { id: 'disposal', label: 'Disposal cost', strip: 5, ctl: 'fader', min: 0, max: 100, fmt: eur, get: () => ECON.disposal, set: (v) => (ECON.disposal = v) },
  { id: 'order', label: 'First order size (of flask)', strip: 6, ctl: 0, min: 0.2, max: 0.95, fmt: (v) => `${(v * 100).toFixed(0)} %`, get: () => ECON.orderFrac, set: (v) => (ECON.orderFrac = v) },
  { id: 'purity', label: 'First purity spec', strip: 6, ctl: 1, min: 0.7, max: 0.99, fmt: (v) => `${(v * 100).toFixed(0)} %`, get: () => ECON.purity, set: (v) => (ECON.purity = v) },
  { id: 'twin', label: 'Second flask cost', strip: 6, ctl: 2, min: 10, max: 1000, log: true, fmt: eur, get: () => BASE.twinCost, set: (v) => (BASE.twinCost = v) },
  { id: 'heater', label: 'Starter heater power', strip: 6, ctl: 'fader', min: 100, max: 1500, fmt: (v) => `${v.toFixed(0)} W`, get: () => BASE.Q, set: (v) => (BASE.Q = v) },
  { id: 'k1', label: 'A→B rate at 60 °C', strip: 7, ctl: 0, min: 0.002, max: 0.05, log: true, fmt: (v) => `half-life ${(Math.LN2 / v).toFixed(0)} s`, get: () => CHEM.k1ref, set: (v) => (CHEM.k1ref = v) },
  { id: 'k2', label: 'B→C rate at 60 °C', strip: 7, ctl: 1, min: 1e-6, max: 1e-3, log: true, fmt: (v) => `half-life ${(Math.LN2 / v / 60).toFixed(0)} min`, get: () => CHEM.k2ref, set: (v) => (CHEM.k2ref = v) },
  { id: 'Ea2', label: 'B→C temperature sensitivity', strip: 7, ctl: 2, min: 80e3, max: 300e3, fmt: (v) => `Ea ${(v / 1e3).toFixed(0)} kJ/mol`, get: () => CHEM.Ea2, set: (v) => (CHEM.Ea2 = v) },
  { id: 'valve', label: 'Valve max flow (gravity)', strip: 7, ctl: 'fader', min: 1e-6, max: 30e-6, log: true, fmt: (v) => `${(v * 6e7).toFixed(0)} mL/min`, get: () => BASE.Fmax, set: (v) => (BASE.Fmax = v) },
  { id: 'UAh', label: 'Mantle → liquid UA', strip: 8, ctl: 0, min: 2, max: 40, log: true, fmt: (v) => `${v.toFixed(1)} W/K`, get: () => BASE.UAh, set: (v) => (BASE.UAh = v) },
  { id: 'Ch', label: 'Mantle heat capacity (lag)', strip: 8, ctl: 1, min: 100, max: 3000, log: true, fmt: (v) => `${v.toFixed(0)} J/K`, get: () => BASE.Ch, set: (v) => (BASE.Ch = v) },
  { id: 'interest', label: 'Loan interest (flat)', strip: 8, ctl: 'fader', min: 0, max: 1, fmt: (v) => `${(v * 100).toFixed(0)} %`, get: () => ECON.interest, set: (v) => (ECON.interest = v) },
  { id: 'UAamb', label: 'Heat loss to room', strip: 8, ctl: 2, min: 0, max: 5, fmt: (v) => `${v.toFixed(2)} W/K`, get: () => BASE.UAamb, set: (v) => (BASE.UAamb = v) },
];

/** Knob position 0..1 <-> value. */
export const toValue = (p: BalanceParam, x: number) => (p.log ? p.min * Math.pow(p.max / p.min, x) : p.min + (p.max - p.min) * x);
export const toKnob = (p: BalanceParam, v: number) => (p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min));

const KEY = 'scaleup.balance.v1';
const DEFAULTS: Record<string, number> = Object.fromEntries(BALANCE.map((p) => [p.id, p.get()]));

export function loadBalance() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>;
    for (const p of BALANCE) if (typeof saved[p.id] === 'number') p.set(saved[p.id]);
  } catch { /* ignore */ }
}
export function saveBalance() {
  try { localStorage.setItem(KEY, JSON.stringify(snapshot())); } catch { /* ignore */ }
}
export function resetBalance() {
  for (const p of BALANCE) p.set(DEFAULTS[p.id]);
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
export function snapshot(): Record<string, number> {
  return Object.fromEntries(BALANCE.map((p) => [p.id, Number(p.get().toPrecision(3))]));
}
