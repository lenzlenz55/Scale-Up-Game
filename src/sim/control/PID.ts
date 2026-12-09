/**
 * Discrete ISA-form PID: u = Kp [ e + (1/Ti) ∫ e dt + Td d(-PV)/dt ]
 * - derivative on measurement (no setpoint kick) with first-order filter Td/N
 * - conditional integration anti-windup
 * - bumpless manual -> auto transfer via initialize()
 */
export class PID {
  Kp = 5; // % output per K
  Ti = 120; // s (integral time); Infinity disables I
  Td = 0; // s
  N = 10; // derivative filter
  outMin = 0;
  outMax = 100;

  private I = 0;
  private D = 0;
  private lastPv = NaN;

  initialize(currentOutput: number, sp: number, pv: number): void {
    this.I = currentOutput - this.Kp * (sp - pv);
    this.D = 0;
    this.lastPv = pv;
  }

  update(sp: number, pv: number, dt: number): number {
    const e = sp - pv;
    const P = this.Kp * e;
    if (Number.isNaN(this.lastPv)) this.lastPv = pv;
    // filtered derivative on measurement (backward difference)
    if (this.Td > 0) {
      const Tf = this.Td / this.N;
      this.D = (Tf / (Tf + dt)) * this.D - ((this.Kp * this.Td) / (Tf + dt)) * (pv - this.lastPv);
    } else {
      this.D = 0;
    }
    this.lastPv = pv;
    const uUnsat = P + this.I + this.D;
    const u = Math.min(this.outMax, Math.max(this.outMin, uUnsat));
    // only integrate when not pushing further into saturation
    const dI = Number.isFinite(this.Ti) && this.Ti > 0 ? (this.Kp / this.Ti) * e * dt : 0;
    const saturatedHigh = uUnsat >= this.outMax && e > 0;
    const saturatedLow = uUnsat <= this.outMin && e < 0;
    if (!saturatedHigh && !saturatedLow) this.I += dI;
    this.I = Math.min(this.outMax, Math.max(this.outMin - this.outMax, this.I));
    return u;
  }
}

/** On/off thermostat with hysteresis band (the cheap controller). */
export class OnOff {
  band = 1.0; // K, half-width
  private on = false;
  update(sp: number, pv: number): number {
    if (pv < sp - this.band) this.on = true;
    else if (pv > sp + this.band) this.on = false;
    return this.on ? 100 : 0;
  }
}
