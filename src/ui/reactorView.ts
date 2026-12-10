import type { Game, Flask } from '../game/game';
import { IX } from '../sim/units/BenchReactor';
import { UPGRADES, type UpgradeId } from '../game/equipment';
import { ECON } from '../game/contracts';
import { CHEM, toC } from '../sim/thermo';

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
interface FlaskFx { bubbles: Bubble[]; drops: number[]; stirAngle: number; ready: boolean; readyT0: number }

/**
 * Draws the bench. Every bought item is visible, and its size follows its
 * physical size: flask radius ~ V^(1/3), mantle thickness ~ power.
 */
export class ReactorView {
  private ctx: CanvasRenderingContext2D;
  private fx: FlaskFx[] = [];
  private time = 0;
  private flash: { id: UpgradeId; t0: number } | null = null;
  private spots: Partial<Record<UpgradeId, Spot>> = {};
  /** Flask centres in canvas pixels, for effects drawn outside the canvas. */
  centers: Spot[] = [];
  private sales: { i: number; t0: number }[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Highlight a freshly bought item for a couple of seconds. */
  celebrate(id: UpgradeId) { this.flash = { id, t0: this.time }; }
  /** Green burst around a flask that was just sold. */
  saleFlash(i: number) { this.sales.push({ i, t0: this.time }); }
  /** Page coordinates of flask i (for DOM effects). */
  flaskPagePos(i: number) {
    const b = this.canvas.getBoundingClientRect(), c = this.centers[i] ?? { x: b.width / 2, y: b.height / 2, r: 0 };
    return { x: b.left + c.x, y: b.top + c.y };
  }

  draw(g: Game, realDt: number) {
    this.time += 1 / 60;
    const c = this.canvas, ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // ---- technicians (idle helpers), bottom right ----
    const nTech = g.owned.tech ?? 0;
    for (let k = 0; k < Math.min(nTech, 8); k++) {
      const x = W - 30 - k * 34, y = H - 40;
      ctx.fillStyle = 'rgba(120,170,140,0.35)'; ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(200,120,60,0.5)'; ctx.fillRect(x - 13, y + 8, 26, 5);
      ctx.fillStyle = '#9ab'; ctx.beginPath(); ctx.arc(x, y - 22, 5, 0, Math.PI * 2); ctx.fill();
    }
    if (nTech) { ctx.fillStyle = '#7a8ba0'; ctx.font = '11px system-ui'; ctx.textAlign = 'right'; ctx.fillText(`${nTech} technician${nTech > 1 ? 's' : ''} at work`, W - 14, H - 12); ctx.textAlign = 'left'; }
    this.spots.tech = { x: W - 30 - 17 * Math.min(nTech, 8), y: H - 40, r: 40 };

    // ---- shared feed bottle with its label ----
    const bx = 24, by = 24;
    ctx.fillStyle = '#1d2a3a'; ctx.strokeStyle = '#7a8ba0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(bx, by, 64, 120, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(70,130,230,0.8)'; ctx.fillRect(bx + 4, by + 22, 56, 94);
    ctx.fillStyle = '#e8f0ff'; ctx.font = 'bold 12px system-ui'; ctx.fillText('Feed A', bx + 10, by + 16);
    ctx.font = '11px system-ui'; ctx.fillStyle = '#cfe';
    ctx.fillText(`${(CHEM.CA0 / 1000).toFixed(1)} mol/L`, bx + 8, by + 44);
    ctx.fillText(`in water`, bx + 8, by + 58);
    ctx.fillText(`${toC(CHEM.Tfeed).toFixed(0)} °C`, bx + 8, by + 72);
    ctx.fillText(`€${ECON.feed.toFixed(0)}/L`, bx + 8, by + 86);

    // ---- flasks in slots ----
    const n = g.flasks.length;
    const x0 = 130, slotW = (W - x0 - 10) / n;
    while (this.fx.length < n) this.fx.push({ bubbles: [], drops: [], stirAngle: 0, ready: false, readyT0: 0 });
    g.flasks.forEach((f, i) => this.drawFlask(g, f, i, x0 + i * slotW, slotW, H, bx, by, realDt));

    // ---- sale bursts ----
    this.sales = this.sales.filter((s) => this.time - s.t0 < 1.2);
    for (const s of this.sales) {
      const c = this.centers[s.i]; if (!c) continue;
      const k = (this.time - s.t0) / 1.2;
      ctx.strokeStyle = `rgba(242,194,48,${1 - k})`; ctx.lineWidth = 6 * (1 - k) + 1;
      for (const m of [1, 1.35]) { ctx.beginPath(); ctx.arc(c.x, c.y, c.r * m * (0.9 + 0.8 * k), 0, Math.PI * 2); ctx.stroke(); }
    }

    // ---- purchase celebration ----
    if (this.flash) {
      const age = this.time - this.flash.t0;
      const spot = this.spots[this.flash.id] ?? { x: W / 2, y: H / 2, r: 80 };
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

  private drawFlask(g: Game, f: Flask, i: number, sx: number, sw: number, H: number, bx: number, by: number, realDt: number) {
    const ctx = this.ctx, r = f.reactor, own = g.owned, fx = this.fx[i];
    const Vl = r.p.Vmax * 1e3;
    const R = Math.min(H * 0.19, sw * 0.17) * Math.cbrt(Vl); // geometric similarity: R ~ V^(1/3)
    const plateH = own.stirrer ? 30 : 0;
    const mantleT = 10 + 6 * Math.log2(Math.max(1, r.p.Qmax / 300)); // thicker = more powerful
    const cx = sx + Math.max(R + mantleT + 70, sw * 0.38), cy = H - R - mantleT - plateH - 30;
    const neckLen = Math.min(60, 0.5 * R);
    const neckTop = Math.max(40, cy - R - neckLen);
    const Vfrac = r.x[IX.V] / r.p.Vmax;
    const surfaceY = cy + R - capHeight(Vfrac * (4 / 3) * Math.PI * R ** 3, R);

    // label
    if (g.flasks.length > 1) { ctx.fillStyle = '#e8f0ff'; ctx.font = 'bold 13px system-ui'; ctx.fillText(`Flask ${i + 1} · strip ${i + 1}`, cx - 40, 20); }

    // feed line: bottle -> (pump, once bought) -> valve -> flask neck. Gravity does the work.
    const lineY = by + 150 + i * 46;
    const outX = bx + 20 + i * 24;
    ctx.strokeStyle = i ? '#7fd8c0' : '#8fa'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(outX, by + 120); ctx.lineTo(outX, lineY); ctx.lineTo(cx, lineY); ctx.lineTo(cx, neckTop + 10); ctx.stroke();
    let vx = bx + 96;
    if (own.pump2) {
      const pr = 14, px = bx + 70;
      ctx.fillStyle = '#151d26'; ctx.strokeStyle = '#cde'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(px, lineY, pr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.translate(px, lineY); ctx.rotate(g.t * (g.broke ? 0 : f.ctl.pump) * 4);
      for (let k = 0; k < 3; k++) { ctx.rotate((2 * Math.PI) / 3); ctx.fillStyle = '#cde'; ctx.fillRect(pr * 0.4, -3, pr * 0.5, 6); }
      ctx.restore();
      if (i === 0) this.spots.pump2 = { x: px, y: lineY, r: pr + 14 };
      vx = bx + 108;
    }
    // valve: bow-tie body, stem and a handle that turns with the opening
    const open = g.broke ? 0 : f.ctl.pump, vs = 11;
    ctx.fillStyle = open > 0.01 ? '#3a8f6a' : '#5a3434'; ctx.strokeStyle = '#dde'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(vx - vs, lineY - vs * 0.7); ctx.lineTo(vx + vs, lineY + vs * 0.7); ctx.lineTo(vx + vs, lineY - vs * 0.7); ctx.lineTo(vx - vs, lineY + vs * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(vx, lineY); ctx.lineTo(vx, lineY - 14); ctx.stroke();
    const th = (Math.PI / 2) * (1 - open); // handle along the pipe = open, across = shut
    ctx.lineWidth = 4; ctx.strokeStyle = '#e8c860';
    ctx.beginPath(); ctx.moveTo(vx - 9 * Math.cos(th), lineY - 14 - 9 * Math.sin(th)); ctx.lineTo(vx + 9 * Math.cos(th), lineY - 14 + 9 * Math.sin(th)); ctx.stroke();
    ctx.fillStyle = '#9ab'; ctx.font = '11px system-ui';
    ctx.fillText(`V-${i + 1}  ${(r.rates.F * 6e7).toFixed(0)} mL/min`, vx + 16, lineY - 6);

    // drops
    if (r.rates.F > 0 && Math.random() < (r.rates.F / r.p.Fmax) * realDt * 30) fx.drops.push(neckTop + 10);
    ctx.fillStyle = 'rgba(90,150,240,0.9)';
    fx.drops = fx.drops.filter((y) => y < surfaceY).map((y) => y + realDt * 400);
    for (const y of fx.drops) { ctx.beginPath(); ctx.arc(cx, y, 3, 0, Math.PI * 2); ctx.fill(); }

    // stir plate
    if (own.stirrer) {
      const pw = 2 * R + 2 * mantleT + 40, top = cy + R + mantleT + 4;
      ctx.fillStyle = '#2a3442'; ctx.strokeStyle = '#4b5d73'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(cx - pw / 2, top, pw, plateH, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#9ab'; ctx.beginPath(); ctx.arc(cx + pw / 2 - 18, top + plateH / 2, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a8ba0'; ctx.font = '10px system-ui'; ctx.fillText(`${Math.round(f.ctl.stir * 1200)} rpm`, cx - pw / 2 + 10, top + plateH / 2 + 4);
      if (i === 0) this.spots.stirrer = { x: cx, y: top + plateH / 2, r: pw / 2 };
    }

    // ready to sell: pulsing golden halo behind the flask, burst when it first gets there
    const ready = f.meetsSpec;
    if (ready && !fx.ready) fx.readyT0 = this.time;
    fx.ready = ready;
    if (ready) {
      const age = this.time - fx.readyT0;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
      const halo = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * (1.9 + 0.15 * pulse));
      halo.addColorStop(0, `rgba(255,226,120,${0.35 + 0.2 * pulse})`);
      halo.addColorStop(0.5, `rgba(120,240,170,${0.12 + 0.08 * pulse})`);
      halo.addColorStop(1, 'rgba(120,240,170,0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(cx, cy, R * 2.1, 0, Math.PI * 2); ctx.fill();
      if (age < 0.8) { // first moment: an expanding ring
        ctx.strokeStyle = `rgba(255,226,120,${1 - age / 0.8})`; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(cx, cy, R * (1 + age * 1.5), 0, Math.PI * 2); ctx.stroke();
      }
    }

    // mantle
    ctx.fillStyle = mantleColor(r.Th_C);
    ctx.beginPath(); ctx.arc(cx, cy, R + mantleT, 0.02 * Math.PI, 0.98 * Math.PI); ctx.closePath(); ctx.fill();
    if (r.Th_C > 80) { ctx.save(); ctx.globalAlpha = Math.min(0.5, (r.Th_C - 80) / 300); ctx.shadowColor = '#f40'; ctx.shadowBlur = 40; ctx.fill(); ctx.restore(); }
    ctx.fillStyle = '#cdb'; ctx.font = 'bold 11px system-ui';
    ctx.fillText(`${r.p.Qmax.toFixed(0)} W mantle`, cx - 34, cy + R + mantleT + plateH + 18);
    if (i === 0) this.spots.mantle600 = this.spots.mantle1200 = { x: cx, y: cy + R * 0.7, r: R + mantleT + 10 };

    // liquid
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    if (Vfrac > 0.0005) {
      const nt = r.nTot || 1;
      const a = r.x[IX.nA] / nt, b = r.x[IX.nB] / nt, cc = r.x[IX.nC] / nt;
      const col = [70 * a + 60 * b + 150 * cc, 130 * a + 200 * b + 90 * cc, 230 * a + 120 * b + 40 * cc].map((v) => Math.round(v));
      ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.88)`;
      ctx.fillRect(cx - R, surfaceY, 2 * R, cy + R - surfaceY);
      const boil = r.rates.boiling ? 1 : Math.max(0, (r.T_C - 85) / 30);
      if (Math.random() < boil * realDt * 60) fx.bubbles.push({ x: cx + (Math.random() - 0.5) * R * 1.4, y: cy + R * 0.9, v: 40 + Math.random() * 60, r: 2 + Math.random() * 4 });
    }
    fx.bubbles = fx.bubbles.filter((bb) => bb.y > surfaceY);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
    for (const bb of fx.bubbles) { bb.y -= bb.v * realDt; ctx.beginPath(); ctx.arc(bb.x, bb.y, bb.r, 0, Math.PI * 2); ctx.stroke(); }
    if (own.stirrer && Vfrac > 0.01) {
      fx.stirAngle += f.ctl.stir * realDt * 25;
      const s = Math.cos(fx.stirAngle) * R * 0.25;
      ctx.strokeStyle = '#eee'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx - s, cy + R - 10); ctx.lineTo(cx + s, cy + R - 10); ctx.stroke();
    }
    ctx.restore();

    // glass
    ctx.strokeStyle = 'rgba(200,230,255,0.85)'; ctx.lineWidth = 3;
    const nw = R * 0.22, ang = Math.asin(nw / R);
    ctx.beginPath();
    ctx.arc(cx, cy, R, -Math.PI / 2 + ang, 1.5 * Math.PI - ang);
    ctx.lineTo(cx - nw, neckTop); ctx.moveTo(cx + nw, neckTop);
    ctx.lineTo(cx + nw, cy - R * Math.cos(ang));
    ctx.stroke();
    ctx.fillStyle = 'rgba(200,230,255,0.6)'; ctx.font = '10px system-ui';
    for (const fr of [0.25, 0.5, 0.75]) {
      const y = cy + R - capHeight(fr * (4 / 3) * Math.PI * R ** 3, R);
      ctx.fillRect(cx + R * 0.55, y, 10, 1);
      ctx.fillText(`${(fr * Vl).toFixed(2)}`, cx + R * 0.55 + 12, y + 3);
    }
    this.centers[i] = { x: cx, y: cy, r: R };
    if (i === 0) this.spots.flask2 = this.spots.flask5 = { x: cx, y: cy, r: R + 20 };
    if (i === 1) this.spots.twin = { x: cx, y: cy, r: R + 30 };

    // ready: glowing glass, sparkles circling it, and a label
    if (fx.ready) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.shadowColor = '#ffd84a'; ctx.shadowBlur = 25 + 20 * pulse;
      ctx.strokeStyle = `rgba(255,220,110,${0.55 + 0.35 * pulse})`; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx, cy, R + 2, 0, Math.PI * 2); ctx.stroke();
      const shine = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      const band = (this.time * 0.6) % 1.6 - 0.3; // a glint sweeping across
      const cl = (v: number) => Math.min(1, Math.max(0, v));
      shine.addColorStop(cl(band - 0.08), 'rgba(255,255,255,0)');
      shine.addColorStop(cl(band), 'rgba(255,255,255,0.35)');
      shine.addColorStop(cl(band + 0.08), 'rgba(255,255,255,0)');
      ctx.fillStyle = shine; ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      for (let k = 0; k < 7; k++) {
        const a = this.time * (0.8 + 0.1 * k) + (k * Math.PI * 2) / 7;
        const rr = R * (1.12 + 0.1 * Math.sin(this.time * 3 + k));
        const tw = 0.5 + 0.5 * Math.sin(this.time * 6 + k * 1.7);
        const x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a), sz = 4 + 6 * tw;
        ctx.fillStyle = `rgba(255,240,170,${0.5 + 0.5 * tw})`;
        ctx.beginPath();
        ctx.moveTo(x, y - sz); ctx.lineTo(x + sz * 0.3, y - sz * 0.3); ctx.lineTo(x + sz, y); ctx.lineTo(x + sz * 0.3, y + sz * 0.3);
        ctx.lineTo(x, y + sz); ctx.lineTo(x - sz * 0.3, y + sz * 0.3); ctx.lineTo(x - sz, y); ctx.lineTo(x - sz * 0.3, y - sz * 0.3); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#ffe27a'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(`\u2726 READY TO SELL \u2726  Rec Arm ${i + 1}`, cx, Math.max(16, neckTop - 30) - 3 * Math.sin(this.time * 4));
      ctx.textAlign = 'left';
    }

    // insulation jacket on the upper half
    if (own.insulation) {
      ctx.strokeStyle = 'rgba(210,215,225,0.75)'; ctx.lineWidth = 9; ctx.setLineDash([10, 4]);
      ctx.beginPath(); ctx.arc(cx, cy, R + 6, Math.PI * 1.02, Math.PI * 1.5 - ang - 0.05); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R + 6, Math.PI * 1.5 + ang + 0.05, Math.PI * 1.98); ctx.stroke();
      ctx.setLineDash([]);
      if (i === 0) this.spots.insulation = { x: cx, y: cy - R * 0.6, r: R + 16 };
    }

    // thermocouple + controller box
    const rx = cx + R + mantleT + 14;
    let ry = cy - 10;
    if (own.thermostat) {
      const bw = own.pid ? 120 : 92, bh = own.pid ? 56 : 42, boxY = Math.max(30, cy - R - 20);
      ctx.strokeStyle = '#d8c070'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx + nw * 0.4, neckTop - 6); ctx.lineTo(cx + nw * 0.4, cy + R * 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + nw * 0.4, neckTop - 6); ctx.quadraticCurveTo(rx - 10, neckTop - 24, rx, boxY + 20); ctx.stroke();
      ctx.fillStyle = '#20262e'; ctx.strokeStyle = own.pid ? '#5fe0a0' : '#d8c070';
      ctx.beginPath(); ctx.roundRect(rx, boxY, bw, bh, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0b0f0c'; ctx.fillRect(rx + 8, boxY + 8, bw - 16, 18);
      ctx.fillStyle = f.ctl.auto ? '#5fe0a0' : '#ff7a50'; ctx.font = 'bold 12px ui-monospace, monospace';
      ctx.fillText(`${f.ctl.setpoint.toFixed(1)} ${f.ctl.auto ? 'AUT' : 'MAN'}`, rx + 12, boxY + 21);
      ctx.fillStyle = '#9ab'; ctx.font = '10px system-ui';
      ctx.fillText(own.pid ? `PID ${g.Kp.toFixed(1)} / ${g.Ti.toFixed(0)} / ${g.Td.toFixed(0)}` : 'ON/OFF', rx + 8, boxY + bh - 7);
      if (i === 0) this.spots.thermostat = this.spots.pid = { x: rx + bw / 2, y: boxY + bh / 2, r: bw / 2 + 12 };
      ry = Math.max(ry, boxY + bh + 26);
    }

    // readouts
    ctx.fillStyle = '#e8f0ff'; ctx.font = 'bold 20px system-ui';
    ctx.fillText(`${r.T_C.toFixed(1)} °C`, rx, ry);
    ctx.font = '13px system-ui'; ctx.fillStyle = '#9ab';
    ctx.fillText(`${r.V_L.toFixed(2)} L`, rx, ry + 21);
    ctx.fillText(`Heater ${f.output.toFixed(0)} %`, rx, ry + 40);
  }
}
