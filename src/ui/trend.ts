import type { Game } from '../game/game';

const COLORS = [
  { T: '#5fe0a0', Th: '#e2553a', out: 'rgba(255,170,60,0.55)', V: 'rgba(90,150,240,0.55)' },
  { T: '#62c6ff', Th: '#ff9a5a', out: 'rgba(255,220,90,0.55)', V: 'rgba(170,140,255,0.55)' },
];

/** Strip-chart recorder: T, mantle T, setpoint (left axis, degC), heater and level (right axis, %), per flask. */
export function drawTrend(canvas: HTMLCanvasElement, g: Game) {
  const ctx = canvas.getContext('2d')!;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const L = 40, Rm = 40, T = 22, B = 22;
  const pw = W - L - Rm, ph = H - T - B;
  const span = 20 * 60; // 20 sim minutes
  const t1 = Math.max(g.t, span), t0 = t1 - span;
  const data = g.trend.filter((p) => p.t >= t0);
  const maxT = Math.max(120, ...data.flatMap((p) => p.f.map((f) => Math.min(300, f.Th))));
  const xOf = (t: number) => L + ((t - t0) / span) * pw;
  const yT = (v: number) => T + ph - (Math.max(0, v) / maxT) * ph;
  const yP = (v: number) => T + ph - (v / 100) * ph;

  ctx.strokeStyle = '#26323f'; ctx.lineWidth = 1; ctx.fillStyle = '#7a8ba0'; ctx.font = '10px system-ui';
  for (let v = 0; v <= maxT; v += 20) { const y = yT(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(`${v}`, 8, y + 3); }
  ctx.fillText('°C', 8, 12);
  for (let m = 0; m <= 20; m += 5) { const x = xOf(t0 + m * 60); ctx.fillText(`${Math.round((t0 + m * 60) / 60)}m`, x - 8, H - 6); }
  for (const v of [0, 50, 100]) ctx.fillText(`${v}%`, L + pw + 6, yP(v) + 3);

  const line = (sel: (p: typeof data[0]) => number | undefined, y: (v: number) => number, color: string, width = 2, dash: number[] = []) => {
    const pts = data.filter((p) => sel(p) !== undefined);
    if (pts.length < 2) return;
    ctx.strokeStyle = color; ctx.setLineDash(dash); ctx.lineWidth = width; ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(xOf(p.t), y(sel(p)!)) : ctx.moveTo(xOf(p.t), y(sel(p)!))));
    ctx.stroke(); ctx.setLineDash([]);
  };
  const n = g.flasks.length;
  for (let i = 0; i < n; i++) {
    const c = COLORS[i % COLORS.length];
    line((p) => p.f[i]?.V, yP, c.V, 1.5);
    line((p) => p.f[i]?.out, yP, c.out, 1.5);
    if (g.flasks[i].ctl.auto) line((p) => p.f[i]?.sp, yT, '#bbb', 1, [5, 4]);
    line((p) => (p.f[i] ? Math.min(300, p.f[i].Th) : undefined), yT, c.Th, 1.5);
    line((p) => p.f[i]?.T, yT, c.T, 2.5);
  }

  let lx = L + 6;
  const item = (name: string, color: string) => { ctx.fillStyle = color; ctx.fillRect(lx, 8, 10, 3); ctx.fillStyle = '#9ab'; ctx.fillText(name, lx + 13, 13); lx += ctx.measureText(name).width + 24; };
  for (let i = 0; i < n; i++) {
    const c = COLORS[i % COLORS.length], tag = n > 1 ? ` ${i + 1}` : '';
    item(`T flask${tag}`, c.T); item(`T mantle${tag}`, c.Th); item(`Heater %${tag}`, c.out); item(`Level %${tag}`, c.V);
  }
}
