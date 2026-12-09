import type { ReactorParams } from '../sim/units/BenchReactor';
import { toK } from '../sim/thermo';

export type UpgradeId =
  | 'stirrer' | 'mantle600' | 'mantle1200' | 'insulation' | 'pump2'
  | 'thermostat' | 'pid' | 'flask2' | 'flask5' | 'tech' | 'pilot';

export interface Upgrade {
  id: UpgradeId;
  name: string;
  desc: string;
  lesson: string; // the engineering idea it teaches
  cost: number;
  repeatable?: boolean;
  costGrowth?: number;
  requires?: UpgradeId[];
}

export const UPGRADES: Upgrade[] = [
  { id: 'stirrer', name: 'Magnetic stir plate', cost: 120,
    desc: 'Unlocks Knob 1C (stirrer). Stirring raises the mantle-to-liquid heat transfer coefficient.',
    lesson: 'Film coefficient h scales roughly with Re^(2/3), i.e. stirrer speed^(2/3).' },
  { id: 'pump2', name: 'Faster peristaltic pump', cost: 100,
    desc: 'Doubles max feed rate on Fader 1.',
    lesson: 'Feed rate sets how fast cold feed (and reactant) accumulates.' },
  { id: 'insulation', name: 'Insulating flask jacket', cost: 150,
    desc: 'Cuts heat loss to the room by two thirds.',
    lesson: 'UA to ambient is a steady parasitic load on your heater.' },
  { id: 'mantle600', name: '600 W heating mantle', cost: 250,
    desc: 'Doubles heater power.',
    lesson: 'More duty, same heat-transfer area: the mantle runs hotter.' },
  { id: 'thermostat', name: 'Thermocouple + on/off thermostat', cost: 200,
    desc: 'Unlocks AUTO mode (Rec Arm 1) and the setpoint knob (Knob 1B). Bang-bang control with 1 K hysteresis.',
    lesson: 'On/off control always oscillates; the heater lag makes it overshoot.' },
  { id: 'pid', name: 'PID temperature controller', cost: 600, requires: ['thermostat'],
    desc: 'Replaces on/off with PID. Knobs 2A/2B/2C tune Kp, Ti, Td.',
    lesson: 'Proportional + integral removes offset; derivative damps the mantle lag.' },
  { id: 'flask2', name: 'Scale up: 2 L flask', cost: 400,
    desc: 'Twice the batch, but heated area only grows with V^(2/3).',
    lesson: 'Scale-up: volume ~ L^3, area ~ L^2. Heating gets slower per litre.' },
  { id: 'mantle1200', name: '1200 W heating mantle', cost: 900, requires: ['mantle600'],
    desc: 'Doubles heater power again.',
    lesson: 'Duty must grow with batch size to keep heat-up time.' },
  { id: 'flask5', name: 'Scale up: 5 L flask', cost: 1500, requires: ['flask2'],
    desc: '5 L batches. Area/volume ratio drops further.',
    lesson: 'At some point you need a jacket or internal coil (Level 2).' },
  { id: 'tech', name: 'Hire lab technician', cost: 300, repeatable: true, costGrowth: 1.6,
    desc: 'Runs copies of your best batch on spare glassware. Earns money while you play (and a bit while you are away).',
    lesson: 'Idle income = your best recipe x parallel trains.' },
  { id: 'pilot', name: 'Pilot plant licence', cost: 8000,
    desc: 'Completes Level 1 and unlocks the pilot plant (tanks + heat exchanger) when Level 2 ships.',
    lesson: 'Graduation!' },
];

export type Owned = Partial<Record<UpgradeId, number>>;

export function upgradeCost(u: Upgrade, owned: Owned): number {
  const n = owned[u.id] ?? 0;
  return Math.round(u.cost * Math.pow(u.costGrowth ?? 1, n));
}

/** Map owned upgrades to physical parameters (all scale-up logic lives here). */
export function reactorParams(owned: Owned): ReactorParams {
  const V = owned.flask5 ? 5e-3 : owned.flask2 ? 2e-3 : 1e-3;
  const s = Math.pow(V / 1e-3, 2 / 3); // area scale factor
  const Q = owned.mantle1200 ? 1200 : owned.mantle600 ? 600 : 300;
  return {
    Vmax: V,
    Vwet: 0.3 * V,
    UAh: 10 * s,
    UAair: 1.0 * s,
    Ch: 500 * s,
    Cg: 420 * s,
    UAamb: (owned.insulation ? 0.5 : 1.5) * s,
    Qmax: Q,
    Fmax: (owned.pump2 ? 20e-6 : 10e-6) * Math.max(1, V / 1e-3 / 2),
    hasStirrer: !!owned.stirrer,
    Tamb: toK(20),
  };
}
