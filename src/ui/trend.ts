import type { Game } from '../game/game';

/** Strip-chart recorder: T, mantle T, setpoint (left axis, degC), output and level (right axis, %). */
export function drawTrend(canvas: HTMLCanvasElement, g: Game) {
  const ctx = canvas.getContext('2d')!;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const L = 40, Rm = 40, T = 10, B = 22;
  const pw = W - L - Rm, ph = H - T - B;
  const span = 20 * 60; // 20 sim minutes
  const t1 = Math.max(g.t, span), t0 = t1 - span;
  const data = g.trend.filter((p) => p.t >= t0);
  const maxT = Math.max(120, ...data.map((p) => Math.min(300, p.Th)));
  const xOf = (t: number) => L + ((t - t0) / span) * pw;
  const yT = (v: number) => T + ph - (Math.max(0, v) / maxT) * ph;
  const yP = (v: number) => T + ph - (v / 100) * ph;

  ctx.strokeStyle = '#26323f'; ctx.lineWidth = 1; ctx.fillStyle = '#7a8ba0'; ctx.font = '10px system-ui';
  for (let v = 0; v <= maxT; v += 20) { const y = yT(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(`${v}`, 8, y + 3); }
  for (let m = 0; m <= 20; m += 5) { const x = xOf(t0 + m * 60); ctx.fillText(`${Math.round((t0 + m * 60) / 60)}m`, x - 8, H - 6); }
  for (const v of [0, 50, 100]) ctx.fillText(`${v}%`, L + pw + 6, yP(v) + 3);

  const line = (sel: (p: typeof data[0]) => number, y: (v: number) => number, color: string, dash: number[] = []) => {
    if (data.length < 2) return;
    ctx.strokeStyle = color; ctx.setLineDash(dash); ctx.lineWidth = 2; ctx.beginPath();
    data.forEach((p, i) => (i ? ctx.lineTo(xOf(p.t), y(sel(p))) : ctx.moveTo(xOf(p.t), y(sel(p)))));
    ctx.stroke(); ctx.setLineDash([]);
  };
  line((p) => p.V, yP, 'rgba(90,150,240,0.6)');
  line((p) => p.out, yP, 'rgba(255,170,60,0.6)');
  if (g.ctl.auto) line((p) => p.sp, yT, '#bbb', [5, 4]);
  line((p) => Math.min(300, p.Th), yT, '#e2553a');
  line((p) => p.T, yT, '#5fe0a0');

  const legend: [string, string][] = [['T reactor', '#5fe0a0'], ['T mantle', '#e2553a'], ['Setpoint', '#bbb'], ['Heater %', 'rgba(255,170,60,0.9)'], ['Level %', 'rgba(90,150,240,0.9)']];
  let lx = L + 6;
  for (const [n, c] of legend) { ctx.fillStyle = c; ctx.fillRect(lx, T + 4, 10, 3); ctx.fillStyle = '#9ab'; ctx.fillText(n, lx + 13, T + 9); lx += ctx.measureText(n).width + 26; }
}
