/**
 * Generic ODE integration. Every process unit exposes dx/dt = f(t, x, u);
 * the solver knows nothing about chemistry, so later levels can stack
 * tanks, exchangers and columns into one state vector and reuse this.
 */
export type DerivFn = (t: number, x: Float64Array, dxdt: Float64Array) => void;

/** Classic 4th-order Runge-Kutta with preallocated work arrays. */
export class RK4 {
  private k1: Float64Array;
  private k2: Float64Array;
  private k3: Float64Array;
  private k4: Float64Array;
  private tmp: Float64Array;

  constructor(n: number) {
    this.k1 = new Float64Array(n);
    this.k2 = new Float64Array(n);
    this.k3 = new Float64Array(n);
    this.k4 = new Float64Array(n);
    this.tmp = new Float64Array(n);
  }

  /** Advance x in place from t to t + h. */
  step(f: DerivFn, t: number, x: Float64Array, h: number): void {
    const { k1, k2, k3, k4, tmp } = this;
    const n = x.length;
    f(t, x, k1);
    for (let i = 0; i < n; i++) tmp[i] = x[i] + 0.5 * h * k1[i];
    f(t + 0.5 * h, tmp, k2);
    for (let i = 0; i < n; i++) tmp[i] = x[i] + 0.5 * h * k2[i];
    f(t + 0.5 * h, tmp, k3);
    for (let i = 0; i < n; i++) tmp[i] = x[i] + h * k3[i];
    f(t + h, tmp, k4);
    for (let i = 0; i < n; i++) x[i] += (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  }
}
