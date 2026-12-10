import { CHEM, WATER, arrhenius, toK } from '../thermo';
import { RK4 } from '../ode';

/**
 * Semi-batch benchtop reactor (A -> B -> C): round-bottom flask in an electric heating mantle,
 * fed by gravity through a valve (or a pump, once bought) with a 1 mol/L solution of A at 20 degC.
 * The feed bottle level hardly changes, so flow = Fmax x opening (linear valve).
 *
 * States (SI):
 *  0 V      liquid volume [m3]
 *  1 nA     moles A
 *  2 nB     moles B (product)
 *  3 nC     moles C (side product)
 *  4 T      liquid + glass temperature [K] (lumped, well mixed)
 *  5 Th     heating mantle temperature [K]
 *  6 Eel    electrical energy used [J]       (quadrature)
 *  7 nFed   moles of A fed [mol]             (quadrature)
 *  8 Vspill volume spilled by overflow [m3]  (quadrature)
 *  9 mVap   solvent boiled off [kg]          (quadrature)
 *
 * Balances:
 *  dV/dt   = F - Fspill - mvap/rho
 *  dnA/dt = F cA0 - r1 V,  dnB/dt = (r1 - r2) V,  dnC/dt = r2 V   (minus spill)
 *  (rho cp V + Cg) dT/dt = rho cp F (Tfeed - T) + UAh phi (Th - T) - UAamb (T - Tamb)
 *                          + sum(-dHj) rj V - mvap dHvap
 *  Ch dTh/dt = Q_el - UAh phi (Th - T) - UAair (Th - Tamb)
 * phi = wetted fraction of the mantle surface; boiling caps T at Tb and turns
 * surplus heat into vapour.
 */
export interface ReactorParams {
  Vmax: number; // m3 brim-full volume
  Vwet: number; // m3 volume that fully covers the heated surface
  UAh: number; // W/K mantle -> liquid, fully wetted, unstirred baseline
  UAair: number; // W/K mantle -> room
  Ch: number; // J/K mantle heat capacity
  Cg: number; // J/K glass heat capacity
  UAamb: number; // W/K liquid -> room
  Qmax: number; // W heater rating
  Fmax: number; // m3/s feed at 100 % valve opening
  hasStirrer: boolean;
  Tamb: number; // K
}

export interface ReactorInputs {
  pump: number; // 0..1 feed valve opening (or pump speed)
  heater: number; // 0..1 (after interlocks)
  stir: number; // 0..1
}

export const NX = 10;
export const IX = { V: 0, nA: 1, nB: 2, nC: 3, T: 4, Th: 5, Eel: 6, nFed: 7, Vspill: 8, mVap: 9 } as const;

/** Heat-transfer enhancement from stirring: h ~ Re^(2/3) ~ N^(2/3). */
export function stirFactor(hasStirrer: boolean, stir: number): number {
  if (!hasStirrer) return 0.5; // natural convection only
  return 0.5 + 1.0 * Math.pow(Math.max(0, Math.min(1, stir)), 2 / 3);
}

export interface ReactorRates {
  F: number;
  Fspill: number;
  r1: number;
  r2: number;
  Qh: number;
  Qamb: number;
  Qrx: number;
  Qel: number;
  mvap: number;
  boiling: boolean;
  phi: number;
}

export class BenchReactor {
  x = new Float64Array(NX);
  u: ReactorInputs = { pump: 0, heater: 0, stir: 0 };
  rates: ReactorRates = { F: 0, Fspill: 0, r1: 0, r2: 0, Qh: 0, Qamb: 0, Qrx: 0, Qel: 0, mvap: 0, boiling: false, phi: 0 };
  private solver = new RK4(NX);
  private readonly f = (t: number, x: Float64Array, dx: Float64Array) => this.deriv(t, x, dx, null);

  constructor(public p: ReactorParams) {
    this.x[IX.T] = p.Tamb;
    this.x[IX.Th] = p.Tamb;
  }

  /** Right-hand side; optionally reports intermediate rates. */
  deriv(_t: number, x: Float64Array, dx: Float64Array, out: ReactorRates | null): void {
    const p = this.p;
    const { rho, cp, Tb, dHvap } = WATER;
    const V = Math.max(0, x[IX.V]);
    const T = x[IX.T];
    const Th = x[IX.Th];

    const F = p.Fmax * this.u.pump;
    const full = V >= p.Vmax;
    const Fspill = full ? F : 0;

    const inv = V > 1e-9 ? 1 / V : 0;
    const cA = Math.max(0, x[IX.nA]) * inv;
    const cB = Math.max(0, x[IX.nB]) * inv;
    const cC = Math.max(0, x[IX.nC]) * inv;

    const k1 = arrhenius(CHEM.k1ref, CHEM.Ea1, CHEM.Tref, T);
    const k2 = arrhenius(CHEM.k2ref, CHEM.Ea2, CHEM.Tref, T);
    const r1 = k1 * cA; // A -> B, mol/(m3 s)
    const r2 = k2 * cB; // B -> C

    const phi = Math.min(1, V / p.Vwet);
    const UAh = p.UAh * phi * stirFactor(p.hasStirrer, this.u.stir);
    const Qel = p.Qmax * this.u.heater;
    const Qh = UAh * (Th - T);
    const Qamb = p.UAamb * (T - p.Tamb);
    const Qrx = (-CHEM.dH1 * r1 + -CHEM.dH2 * r2) * V;
    const Qfeed = rho * cp * F * (CHEM.Tfeed - T);
    const Cl = rho * cp * V + p.Cg;

    let Qnet = Qfeed + Qh - Qamb + Qrx;
    let mvap = 0;
    let boiling = false;
    if (T >= Tb && Qnet > 0 && V > 1e-7) {
      mvap = Qnet / dHvap; // surplus heat evaporates solvent
      Qnet = 0;
      boiling = true;
    }

    dx[IX.V] = F - Fspill - mvap / rho;
    dx[IX.nA] = F * CHEM.CA0 - r1 * V - Fspill * cA;
    dx[IX.nB] = (r1 - r2) * V - Fspill * cB;
    dx[IX.nC] = r2 * V - Fspill * cC;
    dx[IX.T] = Qnet / Cl;
    dx[IX.Th] = (Qel - Qh - p.UAair * (Th - p.Tamb)) / p.Ch;
    dx[IX.Eel] = Qel;
    dx[IX.nFed] = F * CHEM.CA0;
    dx[IX.Vspill] = Fspill;
    dx[IX.mVap] = mvap;

    if (out) {
      out.F = F; out.Fspill = Fspill; out.r1 = r1; out.r2 = r2; out.Qh = Qh; out.Qamb = Qamb;
      out.Qrx = Qrx; out.Qel = Qel; out.mvap = mvap; out.boiling = boiling; out.phi = phi;
    }
  }

  step(t: number, h: number): void {
    this.solver.step(this.f, t, this.x, h);
    const x = this.x;
    // algebraic constraints the explicit step can slightly violate
    if (x[IX.V] < 0) x[IX.V] = 0;
    if (x[IX.V] > this.p.Vmax) x[IX.V] = this.p.Vmax;
    for (const i of [IX.nA, IX.nB, IX.nC]) if (x[i] < 0) x[i] = 0;
    if (x[IX.T] > WATER.Tb) x[IX.T] = WATER.Tb;
    this.deriv(t + h, x, new Float64Array(NX), this.rates);
  }

  /** Empty the flask (batch sold/dumped). Glass keeps its temperature. */
  drain(): void {
    const x = this.x;
    x[IX.V] = 0; x[IX.nA] = 0; x[IX.nB] = 0; x[IX.nC] = 0;
    x[IX.Eel] = 0; x[IX.nFed] = 0; x[IX.Vspill] = 0; x[IX.mVap] = 0;
  }

  // Convenience readouts in engineering units
  get V_L() { return this.x[IX.V] * 1e3; }
  get T_C() { return this.x[IX.T] - toK(0); }
  get Th_C() { return this.x[IX.Th] - toK(0); }
  get nTot() { return this.x[IX.nA] + this.x[IX.nB] + this.x[IX.nC]; }
  /** Product purity on a solute mole basis, B / (A + B + C). */
  get purity() { const n = this.nTot; return n > 1e-9 ? this.x[IX.nB] / n : 0; }
  /** Fractional conversion of A that has been fed. */
  get conversion() { const f = this.x[IX.nFed]; return f > 1e-9 ? 1 - this.x[IX.nA] / f : 0; }
  /** Selectivity B/(B+C). */
  get selectivity() { const s = this.x[IX.nB] + this.x[IX.nC]; return s > 1e-9 ? this.x[IX.nB] / s : 1; }
}
