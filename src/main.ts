import './style.css';
import { Game, SPEEDS } from './game/game';
import { MidiMix, MIX, bindKey, type Binding } from './midi/midimix';
import { ReactorView } from './ui/reactorView';
import { UPGRADES, upgradeCost, type UpgradeId } from './game/equipment';
import { IX } from './sim/units/BenchReactor';
import { CHARACTERS, INTRO, afterSale, workingLine, offSpecLine, disposedLine, type Line } from './game/story';
import { drawTrend } from './ui/trend';

const $ = (id: string) => document.getElementById(id)!;
const eur = (v: number) => `€${v.toLocaleString('en-US', { maximumFractionDigits: v < 100 ? 1 : 0 })}`;
const game = new Game();
const midi = new MidiMix();
const view = new ReactorView($('reactor') as HTMLCanvasElement);

// ---------- dialogue ----------
/** A line that waits for an answer pauses the simulation. */
let pending: Line | null = null;
let onAnswer: ((i: number) => void) | null = null;

function ask(line: Line, then: (i: number) => void) { pending = line; onAnswer = then; renderDialogue(); }

function answer(i = 0) {
  if (!pending || !pending.answers || i >= pending.answers.length) return;
  const cb = onAnswer;
  pending = null; onAnswer = null;
  cb?.(i);
  renderDialogue();
}

function nextIntro() {
  if (game.story < INTRO.length) ask(INTRO[game.story](game), () => { game.story++; game.save(); nextIntro(); });
}

let dlgSig = '';
function renderDialogue() {
  const line = pending ?? workingLine(game);
  const sig = line.text + (pending ? '!' : '');
  if (sig === dlgSig) return;
  dlgSig = sig;
  const c = CHARACTERS[line.who];
  const el = $('dialogue');
  el.className = 'dialogue' + (pending ? ' ask' : '');
  el.innerHTML = `<div class="avatar" style="background:${c.color}">${c.initials}</div>
    <div><div class="who"><b>${c.name}</b> · ${c.role}</div><div class="text">${line.text}</div>
    ${line.answers ? line.answers.map((a, i) => `<button class="${i ? '' : 'primary'}" data-answer="${i}">${a} <small>(${i ? 'Mute 8 / D' : 'Rec Arm 8 / Space'})</small></button>`).join(' ') : ''}</div>`;
  el.querySelectorAll<HTMLElement>('[data-answer]').forEach((b) => b.addEventListener('click', () => answer(Number(b.dataset.answer))));
}

function sell() {
  if (pending) { answer(0); return; }
  if (game.reactor.V_L < 0.01) return;
  if (!game.pureEnough) {
    ask(offSpecLine(game), (i) => { if (i === 1) { const loss = game.dispose(); ask(disposedLine(loss), () => {}); } });
    return;
  }
  const s = game.sell();
  if (!s) return;
  const first = s.profit > 0 && !game.shopUnlocked; // shop opens with the first real money
  ask(afterSale(s, first), () => { if (first) { game.shopUnlocked = true; game.save(); } });
}

// ---------- controls (one place maps hardware to game) ----------
interface Cont { id: string; name: string; map: string; bind: Binding; get: () => number; set: (v: number) => void; fmt: () => string; unlocked: () => boolean }
interface Btn { id: string; name: string; map: string; bind: Binding; press: () => void; led: () => boolean; unlocked: () => boolean; key: string; hidden?: boolean }

const conts: Cont[] = [
  { id: 'pump', name: 'Feed pump', map: 'Fader 1', bind: MIX.fader(1), get: () => game.ctl.pump, set: (v) => (game.ctl.pump = v),
    fmt: () => `${(game.ctl.pump * 100).toFixed(0)} %`, unlocked: () => true },
  { id: 'heater', name: 'Heater', map: 'Knob 1 (top)', bind: MIX.knob(1, 0), get: () => game.ctl.heater, set: (v) => (game.ctl.heater = v),
    fmt: () => `${(game.ctl.heater * 100).toFixed(0)} %${game.ctl.auto ? ' (AUTO)' : ''}`, unlocked: () => true },
  { id: 'sp', name: 'Setpoint', map: 'Knob 1 (middle)', bind: MIX.knob(1, 1), get: () => (game.ctl.setpoint - 20) / 90, set: (v) => (game.ctl.setpoint = Math.round((20 + 90 * v) * 2) / 2),
    fmt: () => `${game.ctl.setpoint.toFixed(1)} °C`, unlocked: () => game.hasController },
  { id: 'stir', name: 'Stirrer', map: 'Knob 1 (bottom)', bind: MIX.knob(1, 2), get: () => game.ctl.stir, set: (v) => (game.ctl.stir = v),
    fmt: () => `${Math.round(game.ctl.stir * 1200)} rpm`, unlocked: () => !!game.owned.stirrer },
  { id: 'kp', name: 'PID gain Kp', map: 'Knob 2 (top)', bind: MIX.knob(2, 0), get: () => game.ctl.kp, set: (v) => (game.ctl.kp = v),
    fmt: () => `${game.Kp.toFixed(1)} %/K`, unlocked: () => game.hasPID },
  { id: 'ti', name: 'PID integral Ti', map: 'Knob 2 (middle)', bind: MIX.knob(2, 1), get: () => game.ctl.ti, set: (v) => (game.ctl.ti = v),
    fmt: () => `${game.Ti.toFixed(0)} s`, unlocked: () => game.hasPID },
  { id: 'td', name: 'PID derivative Td', map: 'Knob 2 (bottom)', bind: MIX.knob(2, 2), get: () => game.ctl.td, set: (v) => (game.ctl.td = v),
    fmt: () => `${game.Td.toFixed(0)} s`, unlocked: () => game.hasPID },
];

const changeSpeed = (d: number) => { game.speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, game.speedIdx + d)); };
const btns: Btn[] = [
  { id: 'sell', name: 'Sell batch', map: 'Rec Arm 8', key: 'Space', bind: MIX.recArm(8), press: sell, led: () => !!pending || game.meetsSpec, unlocked: () => true },
  { id: 'alt', name: 'Second answer', map: 'Mute 8', key: 'D', bind: MIX.mute(8), press: () => answer(1), led: () => (pending?.answers?.length ?? 0) > 1, unlocked: () => true, hidden: true },
  { id: 'auto', name: 'AUTO / MAN', map: 'Rec Arm 1', key: 'M', bind: MIX.recArm(1), press: () => game.setAuto(!game.ctl.auto), led: () => game.ctl.auto, unlocked: () => game.hasController },
  { id: 'slower', name: 'Slower', map: 'Bank ◀', key: '[', bind: MIX.bankLeft, press: () => changeSpeed(-1), led: () => false, unlocked: () => true, hidden: true },
  { id: 'faster', name: 'Faster', map: 'Bank ▶', key: ']', bind: MIX.bankRight, press: () => changeSpeed(1), led: () => false, unlocked: () => true, hidden: true },
  { id: 'pause', name: 'Pause', map: 'Solo', key: 'P', bind: MIX.solo, press: () => (game.paused = !game.paused), led: () => game.paused, unlocked: () => true, hidden: true },
];

// MIDI learn overrides
const MAP_KEY = 'scaleup.midimap.v1';
const overrides: Record<string, Binding> = JSON.parse(localStorage.getItem(MAP_KEY) ?? '{}');
for (const c of [...conts, ...btns]) if (overrides[c.id]) c.bind = overrides[c.id];

function bindAll() {
  midi.clearHandlers();
  for (const c of conts) midi.onCC(c.bind, (v) => { if (c.unlocked()) c.set(v); });
  for (const b of btns) midi.onNote(b.bind, () => { if (b.unlocked()) b.press(); });
}
bindAll();

const controlsEl = $('controls');
let ctlSig = '';
function buildControls() {
  const visC = conts.filter((c) => c.unlocked());
  const visB = btns.filter((b) => b.unlocked() && !b.hidden);
  const sig = visC.map((c) => c.id + bindKey(c.bind)).join() + visB.map((b) => b.id).join();
  if (sig === ctlSig) return;
  ctlSig = sig;
  controlsEl.innerHTML = visC.map((c) => `
    <div class="ctl" id="c-${c.id}">
      <span class="name">${c.name}</span><span class="val" id="v-${c.id}"></span>
      <span class="map">${c.map} <button class="learn" data-learn="${c.id}" title="MIDI learn: click, then move a control">learn</button></span><span></span>
      <input type="range" min="0" max="1" step="0.005" id="r-${c.id}" />
    </div>`).join('') +
    `<div class="btnrow">${visB.map((b) => `<button id="b-${b.id}"><span class="led"></span>${b.name} <small>(${b.map} · <kbd>${b.key}</kbd>)</small></button>`).join('')}</div>`;
  for (const c of visC) {
    const r = $(`r-${c.id}`) as HTMLInputElement;
    r.addEventListener('input', () => c.set(parseFloat(r.value)));
  }
  for (const b of visB) $(`b-${b.id}`).addEventListener('click', () => b.press());
  controlsEl.querySelectorAll<HTMLButtonElement>('[data-learn]').forEach((el) => el.addEventListener('click', () => {
    const c = conts.find((x) => x.id === el.dataset.learn)!;
    el.classList.add('active'); el.textContent = 'move…';
    midi.learnCallback = (b) => {
      for (const o of conts) if (o !== c && bindKey(o.bind) === bindKey(b)) o.bind = { kind: 'cc', num: -1 };
      c.bind = b; overrides[c.id] = b; localStorage.setItem(MAP_KEY, JSON.stringify(overrides));
      bindAll(); ctlSig = ''; buildControls();
    };
  }));
}

// ---------- keyboard fallback ----------
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' && e.key.startsWith('Arrow')) return;
  const step = e.shiftKey ? 0.01 : 0.05;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  switch (e.key) {
    case 'ArrowUp': game.ctl.pump = clamp(game.ctl.pump + step); break;
    case 'ArrowDown': game.ctl.pump = clamp(game.ctl.pump - step); break;
    case 'ArrowRight': game.ctl.heater = clamp(game.ctl.heater + step); break;
    case 'ArrowLeft': game.ctl.heater = clamp(game.ctl.heater - step); break;
    case ' ': case 'Enter': sell(); break;
    default: {
      const b = btns.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (b && b.unlocked()) b.press(); else return;
    }
  }
  e.preventDefault();
});

// ---------- shop (appears after the first money) ----------
let shopSig = '';
function renderShop() {
  ($('shopCard') as HTMLElement).hidden = !game.shopUnlocked;
  if (!game.shopUnlocked) return;
  const sig = JSON.stringify([game.owned, UPGRADES.map((u) => game.money >= upgradeCost(u, game.owned))]);
  if (sig === shopSig) return;
  shopSig = sig;
  $('shop').innerHTML = UPGRADES.map((u) => {
    const owned = !u.repeatable && !!game.owned[u.id];
    const cost = upgradeCost(u, game.owned);
    const locked = u.requires?.some((r) => !game.owned[r]);
    const can = !owned && !locked && game.money >= cost;
    const count = u.repeatable && game.owned[u.id] ? ` ×${game.owned[u.id]}` : '';
    return `<div class="shopitem ${owned ? 'owned' : ''}">
      <b class="title">${u.name}${count}</b>
      <button data-buy="${u.id}" ${can ? '' : 'disabled'} class="${can ? 'primary' : ''}">${owned ? 'Owned' : locked ? 'Locked' : eur(cost)}</button>
      <span class="desc">${u.desc}</span><span></span></div>`;
  }).join('');
  $('shop').querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((el) => el.addEventListener('click', () => {
    const id = el.dataset.buy as UpgradeId;
    if (game.buy(id)) view.celebrate(id);
  }));
}

// ---------- render loop ----------
let last = performance.now();
let uiTimer = 0;
function frame(now: number) {
  const dt = (now - last) / 1000; last = now;
  if (!pending) game.tick(dt);
  view.draw(game, game.paused || pending ? 0 : dt);
  uiTimer += dt;
  if (uiTimer > 0.1) { uiTimer = 0; updateUi(); }
  requestAnimationFrame(frame);
}

function updateUi() {
  const r = game.reactor, c = game.contract;
  $('money').textContent = eur(game.money);
  $('rate').textContent = game.techs ? `+${eur(game.techRate * 60)}/min` : '';
  const ms = $('midiStatus'); ms.textContent = midi.status; ms.className = 'midi' + (midi.connected ? ' ok' : '');
  $('footer').innerHTML = `Speed ${game.paused ? 'PAUSED' : game.speed + '×'} · Bank ◀ ▶ or <kbd>[</kbd> <kbd>]</kbd> to change, Solo or <kbd>P</kbd> to pause · Keyboard: <kbd>↑</kbd><kbd>↓</kbd> pump, <kbd>←</kbd><kbd>→</kbd> heater` +
    (midi.lastMessage ? ` · Last MIDI: ${midi.lastMessage}` : '');
  renderDialogue();

  const nB = r.x[IX.nB];
  const okB = nB >= c.minB, okP = r.purity >= c.minPurity;
  $('contract').innerHTML = `<h3>Order · ${c.customer}</h3>
    <div class="contract">
      <div class="row"><span>Product B</span><span class="${okB ? 'ok' : 'no'}">${nB.toFixed(2)} / ${c.minB.toFixed(2)} mol</span></div>
      <div class="row"><span>Purity</span><span class="${okP ? 'ok' : 'no'}">${(r.purity * 100).toFixed(1)} / ${(c.minPurity * 100).toFixed(0)} %</span></div>
      <div class="row"><span>Price</span><span>${eur(c.price)} per mol B</span></div>
    </div>`;

  buildControls();
  for (const ct of conts) {
    if (!ct.unlocked()) continue;
    $(`v-${ct.id}`).textContent = ct.fmt();
    const rng = $(`r-${ct.id}`) as HTMLInputElement;
    if (document.activeElement !== rng) rng.value = String(ct.get());
  }
  for (const b of btns) {
    const on = b.unlocked() && b.led();
    document.querySelector(`#b-${b.id} .led`)?.classList.toggle('on', on);
    midi.led(b.bind, on);
  }
  renderShop();
  drawTrend($('trend') as HTMLCanvasElement, game);
}

// ---------- title menu ----------
const menu = $('menu') as HTMLElement;
$('brand').addEventListener('click', (e) => { if (!menu.contains(e.target as Node)) menu.hidden = !menu.hidden; });
document.addEventListener('click', (e) => { if (!$('brand').contains(e.target as Node)) menu.hidden = true; });
const restartBtn = $('mRestart') as HTMLButtonElement;
restartBtn.addEventListener('click', () => {
  if (restartBtn.dataset.armed === '1') game.reset();
  else { restartBtn.dataset.armed = '1'; restartBtn.textContent = 'Sure? Click again to restart'; }
});
const DEV_KEY = 'scaleup.dev';
const devBox = $('mDev') as HTMLInputElement;
devBox.checked = localStorage.getItem(DEV_KEY) === '1';
const syncDev = () => { ($('devPanel') as HTMLElement).hidden = !devBox.checked; localStorage.setItem(DEV_KEY, devBox.checked ? '1' : '0'); };
devBox.addEventListener('change', syncDev); syncDev();

setInterval(() => game.save(), 10000);
window.addEventListener('beforeunload', () => { game.save(); midi.allLedsOff(); });
midi.start();
nextIntro();
requestAnimationFrame(frame);
