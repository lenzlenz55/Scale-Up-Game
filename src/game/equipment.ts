import type { ReactorParams } from '../sim/units/BenchReactor';
import { toK } from '../sim/thermo';

export type UpgradeId =
  | 'stirrer' | 'mantle600' | 'mantle1200' | 'insulation' | 'pump2'
  | 'thermostat' | 'pid' | 'flask2' | 'flask5' | 'tech' | 'pilot' | 'twin';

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

/** Base equipment values; the balance knobs tune these live. */
export const BASE = {
  Q: 300, // W heater rating of the starter mantle
  Fmax: 4e-6, // m3/s gravity feed through the fully open valve (240 mL/min)
  UAh: 10, // W/K mantle -> liquid (1 L, fully wetted, unstirred)
  Ch: 500, // J/K mantle heat capacity
  UAamb: 1.5, // W/K flask -> room
  twinCost: 60, // EUR for the second flask
};

export const UPGRADES: Upgrade[] = [
  { id: 'twin', name: 'Second flask', cost: 60,
    desc: 'A second flask + mantle + feed valve on strip 2 of the MIDI Mix. Twice the orders, twice the hands needed.',
    lesson: 'Parallel trains: capacity scales with the number of units, so does the work.' },
  { id: 'stirrer', name: 'Magnetic stir plate', cost: 120,
    desc: 'Unlocks the bottom knob of each flask strip (stirrer). Stirring raises the mantle-to-liquid heat transfer coefficient.',
    lesson: 'Film coefficient h scales roughly with Re^(2/3), i.e. stirrer speed^(2/3).' },
  { id: 'pump2', name: 'Peristaltic feed pump', cost: 100,
    desc: 'Pumps the feed instead of letting it trickle down by gravity: 2.5\u00d7 faster filling. The fader still sets the flow.',
    lesson: 'Gravity flow is limited by the height of the bottle; a pump adds pressure.' },
  { id: 'insulation', name: 'Insulating flask jacket', cost: 150,
    desc: 'Cuts heat loss to the room by two thirds.',
    lesson: 'UA to ambient is a steady parasitic load on your heater.' },
  { id: 'mantle600', name: '600 W heating mantle', cost: 250,
    desc: 'Doubles heater power.',
    lesson: 'More duty, same heat-transfer area: the mantle runs hotter.' },
  { id: 'thermostat', name: 'Thermocouple + on/off thermostat', cost: 200,
    desc: 'Unlocks AUTO mode (Mute button of each strip) and the setpoint knob (middle knob). Bang-bang control with 1 K hysteresis.',
    lesson: 'On/off control always oscillates; the heater lag makes it overshoot.' },
  { id: 'pid', name: 'PID temperature controller', cost: 600, requires: ['thermostat'],
    desc: 'Replaces on/off with PID. Strip 4 knobs tune Kp, Ti, Td.',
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
  const base = u.id === 'twin' ? BASE.twinCost : u.cost;
  return Math.round(base * Math.pow(u.costGrowth ?? 1, n));
}

/** Map owned upgrades to physical parameters (all scale-up logic lives here). */
export function reactorParams(owned: Owned): ReactorParams {
  const V = owned.flask5 ? 5e-3 : owned.flask2 ? 2e-3 : 1e-3;
  const s = Math.pow(V / 1e-3, 2 / 3); // area scale factor
  const Q = BASE.Q * (owned.mantle1200 ? 4 : owned.mantle600 ? 2 : 1);
  return {
    Vmax: V,
    Vwet: 0.3 * V,
    UAh: BASE.UAh * s,
    UAair: 1.0 * s,
    Ch: BASE.Ch * s,
    Cg: 420 * s,
    UAamb: BASE.UAamb * (owned.insulation ? 1 / 3 : 1) * s,
    Qmax: Q,
    Fmax: BASE.Fmax * (owned.pump2 ? 2.5 : 1) * Math.max(1, V / 1e-3 / 2),
    hasStirrer: !!owned.stirrer,
    Tamb: toK(20),
  };
}
