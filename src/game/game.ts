import { BenchReactor, IX } from '../sim/units/BenchReactor';
import { PID, OnOff } from '../sim/control/PID';
import { UPGRADES, reactorParams, upgradeCost, type Owned, type UpgradeId } from './equipment';
import { makeContract, settle, COSTS, type Contract, type Settlement } from './contracts';

export const SPEEDS = [1, 2, 5, 10, 20, 50];
const H = 0.05; // s, integration step (sim time)
const TS = 1.0; // s, controller sample time (sim time)
const SAVE_KEY = 'scaleup.save.v1';

export interface Controls {
  pump: number; // 0..1
  heater: number; // 0..1 manual output
  setpoint: number; // degC
  stir: number; // 0..1
  kp: number; // 0..1 knob positions (mapped log)
  ti: number;
  td: number;
  heaterOn: boolean;
  auto: boolean;
}

export interface TrendPoint { t: number; T: number; Th: number; sp: number; out: number; V: number }

export class Game {
  money = 150;
  owned: Owned = {};
  contractsDone = 0;
  bestProfit = 0;
  totalEarned = 0;
  story = 0; // index into the dialogue script
  shopUnlocked = false;
  t = 0; // sim seconds
  speedIdx = 3;
  paused = false;
  reactor: BenchReactor;
  contract: Contract;
  ctl: Controls = { pump: 0, heater: 0, setpoint: 60, stir: 0.5, kp: 0.5, ti: 0.5, td: 0, heaterOn: true, auto: false };
  output = 0; // % actually sent to heater
  trend: TrendPoint[] = [];
  lastSettlement: Settlement | null = null;
  log: string[] = [];
  techAccumulator = 0;
  private pid = new PID();
  private onoff = new OnOff();
  private ctlTimer = 0;
  private trendTimer = 0;
  onEvent?: (msg: string, kind?: 'good' | 'bad' | 'info') => void;

  constructor() {
    this.load();
    this.reactor = new BenchReactor(reactorParams(this.owned));
    this.contract = makeContract(this.contractsDone, this.reactor.p.Vmax);
  }

  get speed() { return SPEEDS[this.speedIdx]; }
  get hasController() { return !!this.owned.thermostat; }
  get hasPID() { return !!this.owned.pid; }
  get techs() { return this.owned.tech ?? 0; }
  /** EUR per real second from technicians (each runs your best batch every ~2 real min at half margin). */
  get techRate() { return this.techs * Math.max(15, this.bestProfit) * 0.5 / 120; }

  /** Knob -> engineering value maps for PID tuning. */
  get Kp() { return 0.5 * Math.pow(100, this.ctl.kp); } // 0.5 .. 50 %/K
  get Ti() { return 10 * Math.pow(100, this.ctl.ti); } // 10 .. 1000 s
  get Td() { return 120 * this.ctl.td; } // 0 .. 120 s

  setAuto(on: boolean) {
    if (on && !this.hasController) { this.onEvent?.('Buy the thermostat to unlock AUTO mode.', 'info'); return; }
    if (on && !this.ctl.auto) this.pid.initialize(this.output, this.ctl.setpoint, this.reactor.T_C);
    this.ctl.auto = on;
  }

  tick(realDt: number) {
    if (this.paused) return;
    const simDt = Math.min(realDt, 0.1) * this.speed;
    this.money += this.techRate * Math.min(realDt, 0.1);
    let remaining = simDt;
    while (remaining > 1e-9) {
      const h = Math.min(H, remaining);
      this.control(h);
      this.reactor.u.pump = this.ctl.pump;
      this.reactor.u.stir = this.owned.stirrer ? this.ctl.stir : 0;
      this.reactor.u.heater = this.output / 100;
      this.reactor.step(this.t, h);
      this.t += h;
      remaining -= h;
      this.trendTimer += h;
      if (this.trendTimer >= 2) { this.trendTimer = 0; this.pushTrend(); }
    }
  }

  private control(h: number) {
    this.ctlTimer += h;
    if (this.ctlTimer >= TS || !this.ctl.auto) {
      const dt = this.ctlTimer;
      this.ctlTimer = 0;
      let out: number;
      if (this.ctl.auto) {
        if (this.hasPID) {
          this.pid.Kp = this.Kp; this.pid.Ti = this.Ti; this.pid.Td = this.Td;
          out = this.pid.update(this.ctl.setpoint, this.reactor.T_C, dt);
        } else {
          out = this.onoff.update(this.ctl.setpoint, this.reactor.T_C);
        }
      } else {
        out = this.ctl.heater * 100;
      }
      if (!this.ctl.heaterOn) out = 0;
      this.output = out;
    }
  }

  private pushTrend() {
    const r = this.reactor;
    this.trend.push({ t: this.t, T: r.T_C, Th: r.Th_C, sp: this.ctl.setpoint, out: this.output, V: (r.x[IX.V] / r.p.Vmax) * 100 });
    if (this.trend.length > 600) this.trend.shift();
  }

  get meetsSpec() {
    const r = this.reactor;
    return r.x[IX.nB] >= this.contract.minB && r.purity >= this.contract.minPurity;
  }

  sell(): Settlement | null {
    const r = this.reactor;
    if (r.V_L < 0.01) { this.onEvent?.('Nothing in the flask to sell.', 'info'); return null; }
    const s = settle(this.contract, r.x[IX.nB], r.purity, r.x[IX.nFed], r.x[IX.Eel]);
    this.money += s.profit;
    this.totalEarned += Math.max(0, s.profit);
    if (s.onSpec) { this.contractsDone++; this.bestProfit = Math.max(this.bestProfit, s.profit); }
    this.lastSettlement = s;
    r.drain();
    this.newContract();
    this.onEvent?.(`${s.onSpec ? 'Batch accepted' : 'Batch off-spec'}: profit €${s.profit.toFixed(0)}. ${s.note}`, s.onSpec ? 'good' : 'bad');
    this.save();
    return s;
  }

  dump() {
    const r = this.reactor;
    const cost = r.x[IX.nFed] * COSTS.feed + r.x[IX.Eel] * COSTS.power;
    this.money -= cost;
    r.drain();
    this.onEvent?.(`Batch dumped (lost €${cost.toFixed(0)} in feed and power).`, 'bad');
  }

  newContract() {
    this.contract = makeContract(this.contractsDone, this.reactor.p.Vmax);
  }

  buy(id: UpgradeId): boolean {
    const u = UPGRADES.find((x) => x.id === id)!;
    const cost = upgradeCost(u, this.owned);
    if (this.money < cost) return false;
    if (!u.repeatable && this.owned[id]) return false;
    if (u.requires?.some((r) => !this.owned[r])) return false;
    this.money -= cost;
    this.owned[id] = (this.owned[id] ?? 0) + 1;
    // swap in new physical parameters, keep the current state
    const x = this.reactor.x.slice();
    const oldV = this.reactor.p.Vmax;
    this.reactor.p = reactorParams(this.owned);
    this.reactor.x.set(x);
    if (this.reactor.p.Vmax !== oldV) this.newContract();
    this.onEvent?.(`Bought: ${u.name}`, 'good');
    this.save();
    return true;
  }

  save() {
    const data = { money: this.money, owned: this.owned, contractsDone: this.contractsDone, bestProfit: this.bestProfit, totalEarned: this.totalEarned, story: this.story, shopUnlocked: this.shopUnlocked, savedAt: Date.now() };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* private mode */ }
  }

  offlineEarnings = 0;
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
      this.shopUnlocked = d.shopUnlocked ?? false;
      const away = Math.min(2 * 3600, Math.max(0, (Date.now() - (d.savedAt ?? Date.now())) / 1000));
      this.offlineEarnings = this.techRate * away * 0.5;
      this.money += this.offlineEarnings;
    } catch { /* corrupt save: start fresh */ }
  }

  reset() {
    localStorage.removeItem(SAVE_KEY);
    location.reload();
  }
}

