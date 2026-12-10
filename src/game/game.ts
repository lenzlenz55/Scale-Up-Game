import { BenchReactor, IX } from '../sim/units/BenchReactor';
import { PID, OnOff } from '../sim/control/PID';
import { UPGRADES, reactorParams, upgradeCost, type Owned, type UpgradeId } from './equipment';
import { makeContract, settle, ECON, type Contract, type Settlement } from './contracts';
import { loadBalance } from './balance';
import { CHEM } from '../sim/thermo';

export const SPEEDS = [1, 2, 5, 10, 20, 50];
const H = 0.05; // s, integration step (sim time)
const TS = 1.0; // s, controller sample time (sim time)
const SAVE_KEY = 'scaleup.save.v3';
/** Successful sales before the shop opens. */
export const SHOP_AFTER = 2;

export interface FlaskControls {
  pump: number; // 0..1
  heater: number; // 0..1 manual output
  setpoint: number; // degC
  stir: number; // 0..1
  auto: boolean;
}

/** One flask with its own pump, mantle, controller and customer order. */
export class Flask {
  reactor: BenchReactor;
  ctl: FlaskControls = { pump: 0, heater: 0, setpoint: 60, stir: 0.5, auto: false };
  output = 0; // % sent to the heater
  contract: Contract;
  pid = new PID();
  onoff = new OnOff();
  ctlTimer = 0;

  constructor(public index: number, owned: Owned, done: number) {
    this.reactor = new BenchReactor(reactorParams(owned));
    this.contract = makeContract(done, this.reactor.p.Vmax);
  }

  get pureEnough() { return this.reactor.purity >= this.contract.minPurity; }
  get meetsSpec() { return this.reactor.x[IX.nB] >= this.contract.minB && this.pureEnough; }
  get empty() { return this.reactor.V_L < 0.01; }
  /**
   * Best purity still reachable: every remaining A turns into B, nothing degrades
   * any more, and the flask is topped up to the brim with fresh feed (also all to B).
   */
  get maxReachablePurity() {
    const x = this.reactor.x;
    const room = Math.max(0, this.reactor.p.Vmax - x[IX.V]) * CHEM.CA0;
    const good = x[IX.nA] + x[IX.nB] + room;
    return good / (good + x[IX.nC]);
  }
  /** Not even the best case can reach the spec: the batch has to go. */
  get hopeless() { return !this.empty && this.maxReachablePurity < this.contract.minPurity; }
}

export interface TrendPoint { t: number; f: { T: number; Th: number; sp: number; out: number; V: number }[] }

export class Game {
  money = ECON.startMoney;
  owned: Owned = {};
  contractsDone = 0;
  bestProfit = 0;
  totalEarned = 0;
  debt = 0; // EUR owed to the lender (principal + interest)
  /** How often Charlie already gave each tutorial warning (they stop after a few). */
  hints = { hot: 0, waste: 0 };
  story = 0; // index into the dialogue script
  t = 0; // sim seconds
  speedIdx = 4;
  paused = false;
  flasks: Flask[] = [];
  /** PID tuning knob positions 0..1 (shared by all flasks). */
  tune = { kp: 0.5, ti: 0.5, td: 0 };
  trend: TrendPoint[] = [];
  lastSettlement: Settlement | null = null;
  private trendTimer = 0;
  private resetting = false;
  offlineEarnings = 0;

  constructor() {
    loadBalance();
    this.money = ECON.startMoney;
    this.load();
    this.syncFlasks();
  }

  get nFlasks() { return 1 + (this.owned.twin ? 1 : 0); }
  get shopUnlocked() { return this.contractsDone >= SHOP_AFTER; }
  get speed() { return SPEEDS[this.speedIdx]; }
  get hasController() { return !!this.owned.thermostat; }
  get hasPID() { return !!this.owned.pid; }
  get techs() { return this.owned.tech ?? 0; }
  /** EUR per real second from technicians (each runs your best batch every ~2 real min at half margin). */
  get techRate() { return (this.techs * Math.max(15, this.bestProfit) * 0.5) / 120; }
  get Kp() { return 0.5 * Math.pow(100, this.tune.kp); } // 0.5 .. 50 %/K
  get Ti() { return 10 * Math.pow(100, this.tune.ti); } // 10 .. 1000 s
  get Td() { return 120 * this.tune.td; } // 0 .. 120 s
  /** Out of money: the feed pumps stop. */
  get broke() { return this.money <= 0; }

  /** Borrow money; owe it back with flat interest, repaid from sales. */
  takeLoan(amount: number) {
    this.money += amount;
    this.debt += amount * (1 + ECON.interest);
    this.save();
  }

  /** Create flasks to match what is owned, keeping existing ones. */
  syncFlasks() {
    while (this.flasks.length < this.nFlasks) this.flasks.push(new Flask(this.flasks.length, this.owned, this.contractsDone));
  }

  /** Re-apply equipment parameters (after a purchase or a balance change), keeping the state. */
  applyParams() {
    for (const f of this.flasks) f.reactor.p = reactorParams(this.owned);
  }

  setAuto(f: Flask, on: boolean) {
    if (on && !this.hasController) return;
    if (on && !f.ctl.auto) f.pid.initialize(f.output, f.ctl.setpoint, f.reactor.T_C);
    f.ctl.auto = on;
  }

  tick(realDt: number) {
    if (this.paused) return;
    const simDt = Math.min(realDt, 0.1) * this.speed;
    this.money += this.techRate * Math.min(realDt, 0.1);
    let remaining = simDt;
    while (remaining > 1e-9) {
      const h = Math.min(H, remaining);
      for (const f of this.flasks) {
        this.control(f, h);
        const r = f.reactor;
        r.u.pump = this.broke ? 0 : f.ctl.pump;
        r.u.stir = this.owned.stirrer ? f.ctl.stir : 0;
        r.u.heater = f.output / 100;
        const fed0 = r.x[IX.nFed];
        r.step(this.t, h);
        this.money -= (r.x[IX.nFed] - fed0) * ECON.feed; // pay for feed as it is pumped
      }
      this.t += h;
      remaining -= h;
      this.trendTimer += h;
      if (this.trendTimer >= 2) { this.trendTimer = 0; this.pushTrend(); }
    }
  }

  private control(f: Flask, h: number) {
    f.ctlTimer += h;
    if (f.ctlTimer < TS && f.ctl.auto) return;
    const dt = f.ctlTimer;
    f.ctlTimer = 0;
    if (!f.ctl.auto) { f.output = f.ctl.heater * 100; return; }
    if (this.hasPID) {
      f.pid.Kp = this.Kp; f.pid.Ti = this.Ti; f.pid.Td = this.Td;
      f.output = f.pid.update(f.ctl.setpoint, f.reactor.T_C, dt);
    } else {
      f.output = f.onoff.update(f.ctl.setpoint, f.reactor.T_C);
    }
  }

  private pushTrend() {
    this.trend.push({
      t: this.t,
      f: this.flasks.map((f) => ({ T: f.reactor.T_C, Th: f.reactor.Th_C, sp: f.ctl.setpoint, out: f.output, V: (f.reactor.x[IX.V] / f.reactor.p.Vmax) * 100 })),
    });
    if (this.trend.length > 600) this.trend.shift();
  }

  /** Sell flask f to its customer. Returns null if empty or off spec. */
  sell(f: Flask): Settlement | null {
    const r = f.reactor;
    if (f.empty || !f.pureEnough) return null;
    const s = settle(f.contract, r.x[IX.nB], r.x[IX.nFed], r.x[IX.Eel]);
    this.money += s.revenue - s.powerCost; // feed was paid while pumping
    s.repaid = Math.min(this.debt, s.revenue * ECON.repayShare); // the lender takes a cut first
    this.money -= s.repaid;
    this.debt -= s.repaid;
    this.totalEarned += Math.max(0, s.profit);
    this.contractsDone++;
    this.bestProfit = Math.max(this.bestProfit, s.profit);
    this.lastSettlement = s;
    r.drain();
    f.contract = makeContract(this.contractsDone, r.p.Vmax);
    this.save();
    return s;
  }

  /** Off-spec batch goes to waste disposal. Returns the total loss on the batch. */
  dispose(f: Flask): number {
    const r = f.reactor;
    const loss = r.x[IX.nFed] * ECON.feed + r.x[IX.Eel] * ECON.power + ECON.disposal;
    this.money -= r.x[IX.Eel] * ECON.power + ECON.disposal;
    r.drain();
    this.save();
    return loss;
  }

  buy(id: UpgradeId): boolean {
    const u = UPGRADES.find((x) => x.id === id)!;
    const cost = upgradeCost(u, this.owned);
    if (this.money < cost) return false;
    if (!u.repeatable && this.owned[id]) return false;
    if (u.requires?.some((r) => !this.owned[r])) return false;
    this.money -= cost;
    this.owned[id] = (this.owned[id] ?? 0) + 1;
    const oldV = this.flasks[0].reactor.p.Vmax;
    this.applyParams();
    this.syncFlasks();
    if (this.flasks[0].reactor.p.Vmax !== oldV) for (const f of this.flasks) f.contract = makeContract(this.contractsDone, f.reactor.p.Vmax);
    this.save();
    return true;
  }

  save() {
    if (this.resetting) return; // don't write the old state back while restarting
    const data = { money: this.money, owned: this.owned, contractsDone: this.contractsDone, bestProfit: this.bestProfit, totalEarned: this.totalEarned, debt: this.debt, hints: this.hints, story: this.story, savedAt: Date.now() };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* private mode */ }
  }

  private load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      this.money = d.money ?? this.money;
      this.owned = d.owned ?? {};
      this.contractsDone = d.contractsDone ?? 0;
      this.bestProfit = d.bestProfit ?? 0;
      this.totalEarned = d.totalEarned ?? 0;
      this.story = d.story ?? 0;
      this.debt = d.debt ?? 0;
      this.hints = { ...this.hints, ...(d.hints ?? {}) };
      const away = Math.min(2 * 3600, Math.max(0, (Date.now() - (d.savedAt ?? Date.now())) / 1000));
      this.offlineEarnings = this.techRate * away * 0.5;
      this.money += this.offlineEarnings;
    } catch { /* corrupt save: start fresh */ }
  }

  reset() {
    this.resetting = true;
    localStorage.removeItem(SAVE_KEY);
    location.reload();
  }
}
