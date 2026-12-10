import type { Game } from '../game/game';
import { IX } from '../sim/units/BenchReactor';
import { UPGRADES, type UpgradeId } from '../game/equipment';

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
  const r = Math.round(90 + 165 * f), g = Math.round(80 + 40 * f * (1 - f) * 2), b = Math.round(70 * (1 - f));
  return `rgb(${r},${g},${b})`;
}

interface Bubble { x: number; y: number; v: number; r: number }
interface Spot { x: number; y: number; r: number }

/**
 * Draws the bench. Every bought item is visible, and its size follows its
 * physical size: flask radius ~ V^(1/3), mantle thickness ~ power.
 */
export class ReactorView {
  private ctx: CanvasRenderingContext2D;
  private bubbles: Bubble[] = [];
  private drops: number[] = [];
  private stirAngle = 0;
  private time = 0;
  private flash: { id: UpgradeId; t0: number } | null = null;
  private spots: Partial<Record<UpgradeId, Spot>> = {};

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Highlight a freshly bought item for a couple of seconds. */
  celebrate(id: UpgradeId) { this.flash = { id, t0: this.time }; }

  draw(g: Game, realDt: number) {
    this.time += 1 / 60;
    const c = this.canvas, ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const r = g.reactor, own = g.owned;
    const Vl = r.p.Vmax * 1e3;
    const R = Math.min(W, H) * 0.19 * Math.cbrt(Vl); // geometric similarity
    const plateH = own.stirrer ? 30 : 0;
    const mantleT = 10 + 6 * Math.log2(r.p.Qmax / 300); // thicker = more powerful
    const cx = W * 0.55, cy = H - R - mantleT - plateH - 22;
    const neckLen = Math.min(60, 0.5 * R);
    const neckTop = Math.max(16, cy - R - neckLen);
    const Vfrac = r.x[IX.V] / r.p.Vmax;
    const surfaceY = cy + R - capHeight(Vfrac * (4 / 3) * Math.PI * R ** 3, R);

    // ---- technicians' benches (idle helpers) in the background ----
    const nTech = own.tech ?? 0;
    for (let k = 0; k < Math.min(nTech, 8); k++) {
      const x = W - 30 - k * 34, y = H - 40;
      ctx.fillStyle = 'rgba(120,170,140,0.35)';
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(200,120,60,0.5)'; ctx.fillRect(x - 13, y + 8, 26, 5);
      ctx.fillStyle = '#9ab'; ctx.beginPath(); ctx.arc(x, y - 22, 5, 0, Math.PI * 2); ctx.fill();
    }
    if (nTech) { ctx.fillStyle = "#7a8ba0"; ctx.font = "11px system-ui"; ctx.textAlign = "right"; ctx.fillText(`${nTech} technician${nTech > 1 ? "s" : ""} at work`, W - 14, H - 12); ctx.textAlign = "left"; }
    this.spots.tech = { x: W - 30 - 17 * Math.min(nTech, 8), y: H - 40, r: 40 };

    // ---- feed bottle + pump ----
    const bx = W * 0.08, by = Math.max(20, neckTop + 10);
    ctx.fillStyle = '#1d2a3a'; ctx.strokeStyle = '#7a8ba0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(bx, by, 60, 110, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(70,130,230,0.8)'; ctx.fillRect(bx + 4, by + 25, 52, 81);
    ctx.fillStyle = '#cfe'; ctx.font = '11px system-ui'; ctx.fillText('Feed A', bx + 8, by + 18);
    ctx.fillText(`€100/L`, bx + 8, by + 60);
    const pr = own.pump2 ? 24 : 16; // bigger pump head
    const px = bx + 30, py = by + 140 + pr;
    ctx.strokeStyle = own.pump2 ? '#cde' : '#9ab'; ctx.lineWidth = own.pump2 ? 3 : 2;
    ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.stroke();
    ctx.save(); ctx.translate(px, py); ctx.rotate(g.t * (g.broke ? 0 : g.ctl.pump) * 4);
    for (let k = 0; k < 3; k++) { ctx.rotate((2 * Math.PI) / 3); ctx.fillStyle = '#9ab'; ctx.fillRect(pr * 0.5, -3, pr * 0.45, 6); }
    ctx.restore();
    ctx.fillStyle = '#9ab'; ctx.font = '12px system-ui';
    ctx.fillText(`Pump ${(r.rates.F * 1e6 * 60).toFixed(0)} mL/min`, px - 40, py + pr + 18);
    this.spots.pump2 = { x: px, y: py, r: pr + 14 };
    ctx.strokeStyle = '#8fa'; ctx.lineWidth = 4;
    const tubeY = Math.max(8, neckTop - 24);
    ctx.beginPath(); ctx.moveTo(px, by + 110); ctx.lineTo(px, py - pr);
    ctx.moveTo(px + pr, py); ctx.lineTo(px + pr + 24, py); ctx.lineTo(px + pr + 24, tubeY); ctx.lineTo(cx, tubeY); ctx.lineTo(cx, neckTop + 10);
    ctx.stroke();

    // drops
    if (r.rates.F > 0 && Math.random() < (r.rates.F / r.p.Fmax) * realDt * 30) this.drops.push(neckTop + 10);
    ctx.fillStyle = 'rgba(90,150,240,0.9)';
    this.drops = this.drops.filter((y) => y < surfaceY).map((y) => y + realDt * 400);
    for (const y of this.drops) { ctx.beginPath(); ctx.arc(cx, y, 3, 0, Math.PI * 2); ctx.fill(); }

    // ---- stir plate ----
    if (own.stirrer) {
      const pw = 2 * R + 2 * mantleT + 40, top = cy + R + mantleT + 4;
      ctx.fillStyle = '#2a3442'; ctx.strokeStyle = '#4b5d73'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(cx - pw / 2, top, pw, plateH, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#9ab'; ctx.beginPath(); ctx.arc(cx + pw / 2 - 18, top + plateH / 2, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a8ba0'; ctx.font = '10px system-ui'; ctx.fillText(`${Math.round(g.ctl.stir * 1200)} rpm`, cx - pw / 2 + 10, top + plateH / 2 + 4);
      this.spots.stirrer = { x: cx, y: top + plateH / 2, r: pw / 2 };
    }

    // ---- heating mantle ----
    ctx.fillStyle = mantleColor(r.Th_C);
    ctx.beginPath(); ctx.arc(cx, cy, R + mantleT, 0.02 * Math.PI, 0.98 * Math.PI); ctx.closePath(); ctx.fill();
    if (r.Th_C > 80) {
      ctx.save(); ctx.globalAlpha = Math.min(0.5, (r.Th_C - 80) / 300);
      ctx.shadowColor = '#f40'; ctx.shadowBlur = 40; ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = '#cdb'; ctx.font = 'bold 11px system-ui';
    ctx.fillText(`${r.p.Qmax} W mantle`, cx - 34, cy + R + mantleT + plateH + 16);
    this.spots.mantle600 = this.spots.mantle1200 = { x: cx, y: cy + R * 0.7, r: R + mantleT + 10 };

    // ---- liquid ----
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    if (Vfrac > 0.0005) {
      const n = r.nTot || 1;
      const a = r.x[IX.nA] / n, b = r.x[IX.nB] / n, cc = r.x[IX.nC] / n;
      const col = [70 * a + 60 * b + 150 * cc, 130 * a + 200 * b + 90 * cc, 230 * a + 120 * b + 40 * cc].map((v) => Math.round(v));
      ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.88)`;
      ctx.fillRect(cx - R, surfaceY, 2 * R, cy + R - surfaceY);
      const boil = r.rates.boiling ? 1 : Math.max(0, (r.T_C - 85) / 30);
      if (Math.random() < boil * realDt * 60) this.bubbles.push({ x: cx + (Math.random() - 0.5) * R * 1.4, y: cy + R * 0.9, v: 40 + Math.random() * 60, r: 2 + Math.random() * 4 });
    }
    this.bubbles = this.bubbles.filter((bb) => bb.y > surfaceY);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
    for (const bb of this.bubbles) { bb.y -= bb.v * realDt; ctx.beginPath(); ctx.arc(bb.x, bb.y, bb.r, 0, Math.PI * 2); ctx.stroke(); }
    if (own.stirrer && Vfrac > 0.01) {
      this.stirAngle += g.ctl.stir * realDt * 25;
      const sx = Math.cos(this.stirAngle) * R * 0.25;
      ctx.strokeStyle = '#eee'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx - sx, cy + R - 10); ctx.lineTo(cx + sx, cy + R - 10); ctx.stroke();
    }
    ctx.restore();

    // ---- glass ----
    ctx.strokeStyle = 'rgba(200,230,255,0.85)'; ctx.lineWidth = 3;
    const nw = R * 0.22, ang = Math.asin(nw / R);
    ctx.beginPath();
    ctx.arc(cx, cy, R, -Math.PI / 2 + ang, 1.5 * Math.PI - ang);
    ctx.lineTo(cx - nw, neckTop); ctx.moveTo(cx + nw, neckTop);
    ctx.lineTo(cx + nw, cy - R * Math.cos(ang));
    ctx.stroke();
    ctx.fillStyle = 'rgba(200,230,255,0.6)'; ctx.font = '10px system-ui';
    for (const f of [0.25, 0.5, 0.75]) {
      const y = cy + R - capHeight(f * (4 / 3) * Math.PI * R ** 3, R);
      ctx.fillRect(cx + R * 0.55, y, 12, 1);
      ctx.fillText(`${(f * Vl).toFixed(2)} L`, cx + R * 0.55 + 15, y + 3);
    }
    this.spots.flask2 = this.spots.flask5 = { x: cx, y: cy, r: R + 20 };

    // ---- insulation jacket on the upper half ----
    if (own.insulation) {
      ctx.strokeStyle = 'rgba(210,215,225,0.75)'; ctx.lineWidth = 9; ctx.setLineDash([10, 4]);
      ctx.beginPath(); ctx.arc(cx, cy, R + 6, Math.PI * 1.02, Math.PI * 1.5 - ang - 0.05); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R + 6, Math.PI * 1.5 + ang + 0.05, Math.PI * 1.98); ctx.stroke();
      ctx.setLineDash([]);
      this.spots.insulation = { x: cx, y: cy - R * 0.6, r: R + 16 };
    }

    // ---- thermocouple + controller box ----
    const boxX = cx + R + 30, boxY = cy - R * 0.2 - 90;
    if (own.thermostat) {
      ctx.strokeStyle = '#d8c070'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx + nw * 0.4, neckTop - 6); ctx.lineTo(cx + nw * 0.4, cy + R * 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + nw * 0.4, neckTop - 6); ctx.quadraticCurveTo(boxX - 20, neckTop - 30, boxX, boxY + 20); ctx.stroke();
      const bw = own.pid ? 130 : 96, bh = own.pid ? 60 : 44;
      ctx.fillStyle = '#20262e'; ctx.strokeStyle = own.pid ? '#5fe0a0' : '#d8c070';
      ctx.beginPath(); ctx.roundRect(boxX, boxY, bw, bh, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0b0f0c'; ctx.fillRect(boxX + 8, boxY + 8, bw - 16, 20);
      ctx.fillStyle = g.ctl.auto ? '#5fe0a0' : '#ff7a50'; ctx.font = 'bold 13px ui-monospace, monospace';
      ctx.fillText(`${g.ctl.setpoint.toFixed(1)} ${g.ctl.auto ? 'AUT' : 'MAN'}`, boxX + 12, boxY + 23);
      ctx.fillStyle = '#9ab'; ctx.font = '10px system-ui';
      ctx.fillText(own.pid ? `PID  Kp ${g.Kp.toFixed(1)}  Ti ${g.Ti.toFixed(0)}  Td ${g.Td.toFixed(0)}` : 'ON/OFF', boxX + 8, boxY + bh - 8);
      this.spots.thermostat = this.spots.pid = { x: boxX + bw / 2, y: boxY + bh / 2, r: bw / 2 + 12 };
    }

    // ---- readouts ----
    const rx = cx + R + 30, ry = Math.max(boxY + 90, cy - 20);
    ctx.fillStyle = '#e8f0ff'; ctx.font = 'bold 22px system-ui';
    ctx.fillText(`${r.T_C.toFixed(1)} °C`, rx, ry);
    ctx.font = '14px system-ui'; ctx.fillStyle = '#9ab';
    ctx.fillText(`${r.V_L.toFixed(2)} L in the flask`, rx, ry + 24);
    ctx.fillText(`Heater ${g.output.toFixed(0)} %`, rx, ry + 46);

    // ---- purchase celebration ----
    if (this.flash) {
      const age = this.time - this.flash.t0;
      const spot = this.spots[this.flash.id] ?? { x: cx, y: cy, r: R };
      if (age > 2.5) this.flash = null;
      else {
        const k = age / 2.5;
        ctx.strokeStyle = `rgba(95,224,160,${1 - k})`; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(spot.x, spot.y, spot.r * (0.8 + 0.6 * k), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = `rgba(95,224,160,${1 - k})`; ctx.font = 'bold 16px system-ui';
        const name = UPGRADES.find((u) => u.id === this.flash!.id)?.name ?? '';
        ctx.fillText(`New: ${name}!`, Math.max(10, spot.x - 80), Math.max(20, spot.y - spot.r - 10 - 20 * k));
      }
    }
  }
}
