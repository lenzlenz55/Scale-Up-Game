import { describe, it, expect } from 'vitest';
import { BenchReactor, IX, type ReactorParams } from '../src/sim/units/BenchReactor';
import { CHEM, WATER, arrhenius, toK } from '../src/sim/thermo';
import { PID } from '../src/sim/control/PID';

const base: ReactorParams = {
  Vmax: 1e-3, Vwet: 3e-4, UAh: 10, UAair: 1, Ch: 500, Cg: 420, UAamb: 1.5, Qmax: 300, Fmax: 10e-6, hasStirrer: false, Tamb: toK(20),
};

function run(r: BenchReactor, seconds: number, h = 0.05) {
  let t = 0;
  while (t < seconds - 1e-9) { r.step(t, h); t += h; }
}

describe('BenchReactor balances', () => {
  it('fills at the pump rate and carries the right moles of A', () => {
    const r = new BenchReactor({ ...base });
    r.u.pump = 0.5;
    run(r, 60);
    expect(r.x[IX.V]).toBeCloseTo(0.5 * 10e-6 * 60, 9);
    expect(r.x[IX.nFed]).toBeCloseTo(0.3, 6);
    // atom balance: A + B + C = fed
    expect(r.nTot).toBeCloseTo(r.x[IX.nFed], 9);
  });

  it('isothermal consecutive A -> B -> C matches the analytic solution', () => {
    const r = new BenchReactor({ ...base, UAamb: 0 });
    const T = toK(75);
    r.x[IX.V] = 1e-3; r.x[IX.nA] = 1; r.x[IX.T] = T; r.x[IX.Th] = T;
    r.p.Cg = 1e12; // hold isothermal
    const t = 300;
    run(r, t);
    const k1 = arrhenius(CHEM.k1ref, CHEM.Ea1, CHEM.Tref, T);
    const k2 = arrhenius(CHEM.k2ref, CHEM.Ea2, CHEM.Tref, T);
    expect(r.x[IX.nA]).toBeCloseTo(Math.exp(-k1 * t), 6);
    expect(r.x[IX.nB]).toBeCloseTo((k1 / (k2 - k1)) * (Math.exp(-k1 * t) - Math.exp(-k2 * t)), 6);
    expect(r.nTot).toBeCloseTo(1, 9);
  });

  it('adiabatic temperature rise matches c dH / (rho cp)', () => {
    const r = new BenchReactor({ ...base, UAamb: 0, Cg: 0, UAh: 0 });
    r.x[IX.V] = 1e-3; r.x[IX.nA] = 1; r.x[IX.T] = toK(50); r.x[IX.Th] = toK(20);
    run(r, 3000);
    const q = -CHEM.dH1 * (r.x[IX.nB] + r.x[IX.nC]) + -CHEM.dH2 * r.x[IX.nC]; // A->B for all, B->C for C
    const dT = q / (WATER.rho * WATER.cp * 1e-3);
    expect(r.x[IX.T] - toK(50)).toBeCloseTo(dT, 3);
    expect(dT).toBeGreaterThan(13);
  });

  it('cools to ambient with time constant C/UA', () => {
    const r = new BenchReactor({ ...base, UAh: 0 });
    r.x[IX.V] = 1e-3; r.x[IX.T] = toK(80);
    const C = WATER.rho * WATER.cp * 1e-3 + base.Cg;
    const tau = C / base.UAamb;
    run(r, 600);
    expect(r.x[IX.T] - toK(20)).toBeCloseTo(60 * Math.exp(-600 / tau), 3);
  });

  it('heater energy is conserved at steady state (mantle + liquid)', () => {
    const r = new BenchReactor({ ...base });
    r.x[IX.V] = 1e-3; r.u.heater = 0.3;
    run(r, 60000, 0.5);
    const Qel = 90;
    const out = base.UAamb * (r.x[IX.T] - base.Tamb) + base.UAair * (r.x[IX.Th] - base.Tamb);
    expect(out).toBeCloseTo(Qel, 2);
  });

  it('boils at 100 C and evaporates surplus heat instead of overheating', () => {
    const r = new BenchReactor({ ...base, Qmax: 1000 });
    r.x[IX.V] = 5e-4; r.x[IX.T] = toK(99); r.x[IX.Th] = toK(200); r.u.heater = 1;
    run(r, 300);
    expect(r.x[IX.T]).toBeLessThanOrEqual(WATER.Tb + 1e-9);
    expect(r.x[IX.mVap]).toBeGreaterThan(0.01);
  });
});

describe('PID', () => {
  it('removes steady-state offset on a first-order plant', () => {
    const pid = new PID(); pid.Kp = 2; pid.Ti = 50;
    let y = 20; const sp = 60;
    for (let t = 0; t < 2000; t++) { const u = pid.update(sp, y, 1); y += (20 + u - y) / 100; }
    expect(y).toBeCloseTo(sp, 1);
  });
});

describe('Hopeless batch detection', () => {
  it('flags a batch only when even topping up with fresh feed cannot reach spec', async () => {
    const { Flask } = await import('../src/game/game');
    const f = new Flask(0, {}, 0);
    f.contract.minPurity = 0.9;
    const x = f.reactor.x;
    // 0.5 L with lots of C: topping up 0.5 L of fresh feed gives (0.1+0.2+0.5)/(1.0) = 0.8 < 0.9
    x[IX.V] = 5e-4; x[IX.nA] = 0.1; x[IX.nB] = 0.2; x[IX.nC] = 0.2;
    expect(f.maxReachablePurity).toBeCloseTo(0.8, 9);
    expect(f.hopeless).toBe(true);
    // same mix but only 0.2 L: room for 0.8 mol fresh feed -> (0.04+0.08+0.8)/1.0 = 0.92 -> still savable
    x[IX.V] = 2e-4; x[IX.nA] = 0.04; x[IX.nB] = 0.08; x[IX.nC] = 0.08;
    expect(f.hopeless).toBe(false);
  });
});
