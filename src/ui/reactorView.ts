import type { Game } from '../game/game';
import { IX } from '../sim/units/BenchReactor';

/** Spherical-cap volume V(h) = pi h^2 (3R - h) / 3, inverted by bisection. */
function capHeight(V: number, R: number): number {
  let lo = 0, hi = 2 * R;
  for (let i = 0; i < 40; i++) {
    const h = 0.5 * (lo + hi);
    if ((Math.PI * h * h * (3 * R - h)) / 3 < V) lo = h; else hi = h;
  }
  return 0.5 * (lo + hi);
}

function mantleColor(Tc: number): string {
  const f = Math.max(0, Math.min(1, (Tc - 20) / 230));
  const r = Math.round(60 + 195 * f), g = Math.round(60 + 60 * f * (1 - f) * 2), b = Math.round(70 * (1 - f));
  return `rgb(${r},${g},${b})`;
}

interface Bubble { x: number; y: number; v: number; r: number }

export class ReactorView {
  private ctx: CanvasRenderingContext2D;
  private bubbles: Bubble[] = [];
  private drops: number[] = [];
  private stirAngle = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(g: Game, realDt: number) {
    const c = this.canvas, ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, Hh = c.clientHeight;
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = Hh * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, Hh);

    const r = g.reactor;
    const cx = W * 0.58, cy = Hh * 0.58;
    const R = Math.min(W, Hh) * 0.26;
    const Vfrac = r.x[IX.V] / r.p.Vmax;

    // feed bottle + pump
    const bx = W * 0.1, by = Hh * 0.18;
    ctx.fillStyle = '#1d2a3a'; ctx.strokeStyle = '#7a8ba0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(bx, by, 60, 110, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(70,130,230,0.8)'; ctx.fillRect(bx + 4, by + 25, 52, 81);
    ctx.fillStyle = '#cfe'; ctx.font = '11px system-ui'; ctx.fillText('Feed A', bx + 8, by + 18);
    ctx.fillText('1 mol/L', bx + 8, by + 60);
    // pump head
    const px = bx + 30, py = by + 150;
    ctx.strokeStyle = '#9ab'; ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.save(); ctx.translate(px, py); ctx.rotate(g.t * g.ctl.pump * 4);
    for (let k = 0; k < 3; k++) { ctx.rotate((2 * Math.PI) / 3); ctx.fillStyle = '#9ab'; ctx.fillRect(8, -3, 7, 6); }
    ctx.restore();
    ctx.fillStyle = '#9ab'; ctx.fillText(`P-101  ${(r.rates.F * 1e6 * 60).toFixed(0)} mL/min`, px - 40, py + 32);
    // tubing to flask neck
    const neckTop = cy - R - 70;
    ctx.strokeStyle = '#8fa'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(px, by + 110); ctx.lineTo(px, py - 16);
    ctx.moveTo(px + 16, py); ctx.lineTo(px + 40, py); ctx.lineTo(px + 40, neckTop - 30); ctx.lineTo(cx, neckTop - 30); ctx.lineTo(cx, neckTop + 10);
    ctx.stroke();

    // drops falling from inlet
    if (r.rates.F > 0 && Math.random() < r.rates.F / r.p.Fmax * realDt * 30) this.drops.push(neckTop + 10);
    ctx.fillStyle = 'rgba(90,150,240,0.9)';
    const surfaceY = cy + R - capHeight(Vfrac * (4 / 3) * Math.PI * R ** 3, R);
    this.drops = this.drops.filter((y) => y < surfaceY);
    this.drops = this.drops.map((y) => y + realDt * 400);
    for (const y of this.drops) { ctx.beginPath(); ctx.arc(cx, y, 3, 0, Math.PI * 2); ctx.fill(); }

    // heating mantle (bottom bowl)
    ctx.fillStyle = mantleColor(r.Th_C);
    ctx.beginPath(); ctx.arc(cx, cy, R + 16, 0.05 * Math.PI, 0.95 * Math.PI); ctx.closePath(); ctx.fill();
    if (r.Th_C > 80) {
      ctx.save(); ctx.globalAlpha = Math.min(0.5, (r.Th_C - 80) / 300);
      ctx.shadowColor = '#f40'; ctx.shadowBlur = 40; ctx.fill(); ctx.restore();
    }

    // liquid
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    if (Vfrac > 0.0005) {
      const n = r.nTot || 1;
      const a = r.x[IX.nA] / n, b = r.x[IX.nB] / n, cc = r.x[IX.nC] / n;
      const col = [70 * a + 60 * b + 150 * cc, 130 * a + 200 * b + 90 * cc, 230 * a + 120 * b + 40 * cc].map((v) => Math.round(v));
      ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.85)`;
      ctx.fillRect(cx - R, surfaceY, 2 * R, cy + R - surfaceY);
      // bubbles: boiling or near-boiling
      const boilIntensity = r.rates.boiling ? 1 : Math.max(0, (r.T_C - 85) / 30);
      if (Math.random() < boilIntensity * realDt * 60) {
        this.bubbles.push({ x: cx + (Math.random() - 0.5) * R * 1.4, y: cy + R * 0.9, v: 40 + Math.random() * 60, r: 2 + Math.random() * 4 });
      }
    }
    this.bubbles = this.bubbles.filter((bb) => bb.y > surfaceY);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
    for (const bb of this.bubbles) { bb.y -= bb.v * realDt; ctx.beginPath(); ctx.arc(bb.x, bb.y, bb.r, 0, Math.PI * 2); ctx.stroke(); }
    // stir bar
    if (g.owned.stirrer && Vfrac > 0.01) {
      this.stirAngle += g.ctl.stir * realDt * 25;
      const sx = Math.cos(this.stirAngle) * 22;
      ctx.strokeStyle = '#eee'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx - sx, cy + R - 10); ctx.lineTo(cx + sx, cy + R - 10); ctx.stroke();
    }
    ctx.restore();

    // glass flask + neck
    ctx.strokeStyle = 'rgba(200,230,255,0.85)'; ctx.lineWidth = 3;
    const nw = R * 0.22;
    const ang = Math.asin(nw / R);
    ctx.beginPath();
    ctx.arc(cx, cy, R, -Math.PI / 2 + ang, 1.5 * Math.PI - ang);
    ctx.lineTo(cx - nw, neckTop); ctx.moveTo(cx + nw, neckTop);
    ctx.lineTo(cx + nw, cy - R * Math.cos(ang));
    ctx.stroke();
    // graduation
    ctx.fillStyle = 'rgba(200,230,255,0.6)'; ctx.font = '10px system-ui';
    for (const f of [0.25, 0.5, 0.75]) {
      const y = cy + R - capHeight(f * (4 / 3) * Math.PI * R ** 3, R);
      ctx.fillRect(cx + R * 0.55, y, 12, 1);
      ctx.fillText(`${(f * r.p.Vmax * 1e3).toFixed(2)} L`, cx + R * 0.55 + 15, y + 3);
    }
    // vapour
    if (r.rates.boiling) {
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(cx + Math.sin(g.t + k) * 10, neckTop - 10 - k * 14, 10 + k * 3, 0, Math.PI * 2); ctx.fill(); }
    }

    // thermocouple tags
    ctx.fillStyle = '#e8f0ff'; ctx.font = 'bold 14px system-ui';
    ctx.fillText(`TI-101 ${r.T_C.toFixed(1)} °C`, cx + R + 22, cy - 10);
    ctx.fillStyle = mantleColor(r.Th_C); ctx.font = '13px system-ui';
    ctx.fillText(`TI-102 mantle ${r.Th_C.toFixed(0)} °C`, cx + R + 22, cy + 12);
    ctx.fillStyle = '#9ab';
    ctx.fillText(`LI-101 ${r.V_L.toFixed(3)} / ${(r.p.Vmax * 1e3).toFixed(0)} L`, cx + R + 22, cy + 34);
    ctx.fillText(`Heater ${g.output.toFixed(0)} % (${(r.rates.Qel).toFixed(0)} W)`, cx + R + 22, cy + 56);
    if (g.heaterTripped) { ctx.fillStyle = '#f55'; ctx.fillText('HEATER TRIPPED', cx + R + 22, cy + 78); }
    ctx.fillStyle = '#9ab';
    ctx.fillText(`${r.p.Qmax} W mantle`, cx - 40, cy + R + 40);
  }
}
