import './style.css';
import { Game, SPEEDS } from './game/game';
import { MidiMix, MIX, bindKey, type Binding } from './midi/midimix';
import { ReactorView } from './ui/reactorView';
import { drawTrend } from './ui/trend';
import { UPGRADES, upgradeCost } from './game/equipment';
import { IX } from './sim/units/BenchReactor';

const $ = (id: string) => document.getElementById(id)!;
const eur = (v: number) => `€${v.toLocaleString('en-US', { maximumFractionDigits: v < 100 ? 1 : 0 })}`;
const game = new Game();
const midi = new MidiMix();
const view = new ReactorView($('reactor') as HTMLCanvasElement);

// ---------- events, log, sound ----------
let audio: AudioContext | null = null;
function beep(freq = 880, dur = 0.15) {
  if (!audio) return;
  const o = audio.createOscillator(), gn = audio.createGain();
  o.frequency.value = freq; o.type = 'square'; gn.gain.value = 0.04;
  o.connect(gn).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
}
window.addEventListener('pointerdown', () => { audio ??= new AudioContext(); }, { once: true });
window.addEventListener('keydown', () => { audio ??= new AudioContext(); }, { once: true });

function log(msg: string, kind: 'good' | 'bad' | 'info' = 'info') {
  game.log.unshift(`<li class="${kind}">[${fmtClock(game.t)}] ${msg}</li>`);
  game.log.length = Math.min(game.log.length, 30);
  $('log').innerHTML = game.log.join('');
  if (kind === 'bad') beep(660); else if (kind === 'good') { beep(990, 0.08); setTimeout(() => beep(1320, 0.1), 90); }
}
game.onEvent = log;
if (game.offlineEarnings > 1) log(`Your technicians earned ${eur(game.offlineEarnings)} while you were away.`, 'good');

function fmtClock(t: number) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ---------- control definitions (one place maps hardware to game) ----------
interface Cont { id: string; name: string; map: string; bind: Binding; get: () => number; set: (v: number) => void; fmt: () => string; unlocked: () => boolean }
interface Btn { id: string; name: string; map: string; bind: Binding; press: () => void; led: () => boolean; unlocked: () => boolean; key: string }

const conts: Cont[] = [
  { id: 'pump', name: 'Feed pump P-101', map: 'Fader 1', bind: MIX.fader(1), get: () => game.ctl.pump, set: (v) => (game.ctl.pump = v),
    fmt: () => `${(game.ctl.pump * 100).toFixed(0)} %`, unlocked: () => true },
  { id: 'heater', name: 'Heater (manual)', map: 'Knob 1A', bind: MIX.knob(1, 0), get: () => game.ctl.heater, set: (v) => (game.ctl.heater = v),
    fmt: () => `${(game.ctl.heater * 100).toFixed(0)} %${game.ctl.auto ? ' (AUTO)' : ''}`, unlocked: () => true },
  { id: 'sp', name: 'Setpoint TIC-101', map: 'Knob 1B', bind: MIX.knob(1, 1), get: () => (game.ctl.setpoint - 20) / 90, set: (v) => (game.ctl.setpoint = Math.round((20 + 90 * v) * 2) / 2),
    fmt: () => `${game.ctl.setpoint.toFixed(1)} °C`, unlocked: () => game.hasController },
  { id: 'stir', name: 'Stirrer', map: 'Knob 1C', bind: MIX.knob(1, 2), get: () => game.ctl.stir, set: (v) => (game.ctl.stir = v),
    fmt: () => `${Math.round(game.ctl.stir * 1200)} rpm`, unlocked: () => !!game.owned.stirrer },
  { id: 'kp', name: 'PID gain Kp', map: 'Knob 2A', bind: MIX.knob(2, 0), get: () => game.ctl.kp, set: (v) => (game.ctl.kp = v),
    fmt: () => `${game.Kp.toFixed(1)} %/K`, unlocked: () => game.hasPID },
  { id: 'ti', name: 'PID integral Ti', map: 'Knob 2B', bind: MIX.knob(2, 1), get: () => game.ctl.ti, set: (v) => (game.ctl.ti = v),
    fmt: () => `${game.Ti.toFixed(0)} s`, unlocked: () => game.hasPID },
  { id: 'td', name: 'PID derivative Td', map: 'Knob 2C', bind: MIX.knob(2, 2), get: () => game.ctl.td, set: (v) => (game.ctl.td = v),
    fmt: () => `${game.Td.toFixed(0)} s`, unlocked: () => game.hasPID },
];

const changeSpeed = (d: number) => { game.speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, game.speedIdx + d)); };
let blink = false;
const btns: Btn[] = [
  { id: 'heaterOn', name: 'Heater power', map: 'Mute 1', key: 'H', bind: MIX.mute(1), press: () => (game.ctl.heaterOn = !game.ctl.heaterOn), led: () => game.ctl.heaterOn && !game.heaterTripped, unlocked: () => true },
  { id: 'auto', name: 'AUTO / MAN', map: 'Rec Arm 1', key: 'M', bind: MIX.recArm(1), press: () => game.setAuto(!game.ctl.auto), led: () => game.ctl.auto, unlocked: () => game.hasController },
  { id: 'ack', name: 'Ack alarms', map: 'Mute 8', key: 'A', bind: MIX.mute(8), press: () => game.ack(), led: () => (game.alarms.unacked ? blink : game.alarms.anyActive), unlocked: () => true },
  { id: 'sell', name: 'Discharge & sell', map: 'Rec Arm 8', key: 'Space', bind: MIX.recArm(8), press: () => game.sell(), led: () => game.meetsSpec, unlocked: () => true },
  { id: 'slower', name: 'Slower', map: 'Bank ◀', key: '[', bind: MIX.bankLeft, press: () => changeSpeed(-1), led: () => false, unlocked: () => true },
  { id: 'faster', name: 'Faster', map: 'Bank ▶', key: ']', bind: MIX.bankRight, press: () => changeSpeed(1), led: () => false, unlocked: () => true },
  { id: 'pause', name: 'Pause', map: 'Solo', key: 'P', bind: MIX.solo, press: () => (game.paused = !game.paused), led: () => game.paused, unlocked: () => true },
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

// ---------- build controls panel ----------
const controlsEl = $('controls');
const bindLabel = (b: Binding) => (b.kind === 'cc' ? `CC${b.num}` : `note ${b.num}`);
function buildControls() {
  controlsEl.innerHTML = conts.map((c) => `
    <div class="ctl" id="c-${c.id}">
      <span class="name">${c.name}</span><span class="val" id="v-${c.id}"></span>
      <span class="map">${c.map} · ${bindLabel(c.bind)} <button class="learn" data-learn="${c.id}" title="MIDI learn: click, then move a control">learn</button></span><span></span>
      <input type="range" min="0" max="1" step="0.005" id="r-${c.id}" />
    </div>`).join('') +
    `<div class="btnrow">${btns.map((b) => `<button id="b-${b.id}" title="${b.map} · key ${b.key}"><span class="led"></span>${b.name} <small>(${b.map} · <kbd>${b.key}</kbd>)</small></button>`).join('')}
     <button id="dump" title="Throw away the batch">Dump batch</button></div>`;
  for (const c of conts) {
    const r = $(`r-${c.id}`) as HTMLInputElement;
    r.addEventListener('input', () => { if (c.unlocked()) c.set(parseFloat(r.value)); });
  }
  for (const b of btns) $(`b-${b.id}`).addEventListener('click', () => b.press());
  $('dump').addEventListener('click', () => game.dump());
  controlsEl.querySelectorAll<HTMLButtonElement>('[data-learn]').forEach((el) => el.addEventListener('click', () => {
    const c = conts.find((x) => x.id === el.dataset.learn)!;
    el.classList.add('active'); el.textContent = 'move…';
    midi.learnCallback = (b) => {
      // free the control from anything else that used it
      for (const o of conts) if (o !== c && bindKey(o.bind) === bindKey(b)) o.bind = { kind: 'cc', num: -1 };
      c.bind = b; overrides[c.id] = b; localStorage.setItem(MAP_KEY, JSON.stringify(overrides));
      bindAll(); buildControls(); log(`${c.name} mapped to ${bindLabel(b)}`);
    };
  }));
}
buildControls();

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
    case '.': if (game.hasController) game.ctl.setpoint = Math.min(110, game.ctl.setpoint + 1); break;
    case ',': if (game.hasController) game.ctl.setpoint = Math.max(20, game.ctl.setpoint - 1); break;
    case ' ': game.sell(); break;
    default: {
      const b = btns.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (b && b.unlocked()) b.press(); else return;
    }
  }
  e.preventDefault();
});

// ---------- shop ----------
let shopSig = '';
function renderShop() {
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
      <span class="desc">${u.desc}</span><span></span>
      <span class="lesson">${u.lesson}</span></div>`;
  }).join('');
  $('shop').querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((el) => el.addEventListener('click', () => {
    if (game.buy(el.dataset.buy as never) && el.dataset.buy === 'pilot') {
      log('Level 1 complete! You run a profitable benchtop lab. The pilot plant (Level 2) is next.', 'good');
    }
  }));
}

// ---------- hints ----------
function hint(): string {
  const r = game.reactor, c = game.contract, V = r.V_L, Vmax = r.p.Vmax * 1e3;
  const needV = c.minB / (r.p.Vmax * 1000) * Vmax; // litres of 1 M feed needed at full conversion
  if (game.heaterTripped) return 'The mantle overheated and tripped. Let it cool below 150 °C, then acknowledge (Mute 8 / A).';
  if (r.rates.Fspill > 0) return 'Overflowing! Pull <b>Fader 1</b> down.';
  if (V < 0.02 && game.ctl.pump < 0.05)
    return `${game.output > 1 ? 'Heater is on with an empty flask (watch the mantle temperature!). ' : ''}Push <b>Fader 1</b> (or <kbd>↑</kbd>) to pump feed into the flask. This order needs at least ~${needV.toFixed(2)} L of feed.`;
  if (V < needV * 1.03 && game.ctl.pump > 0) return `Filling… aim for about ${(needV * 1.1).toFixed(2)} L (a little extra covers incomplete conversion).`;
  if (game.ctl.pump > 0 && V >= needV * 1.03) return 'Enough feed. Pull <b>Fader 1</b> down before the flask overflows.';
  if (game.output < 1 && r.T_C < 45 && V > 0.05) return 'Turn <b>Knob 1A</b> (or <kbd>→</kbd>) to heat. Hotter is faster, but above ~70 °C the side reaction eats your purity.';
  if (r.T_C > 75) return 'Getting hot: the side product C (brown) forms faster than B above ~70 °C. Back off the heater. Remember the mantle stores heat and keeps pushing.';
  if (game.meetsSpec) return 'On spec! Press <b>Rec Arm 8</b> (or <kbd>Space</kbd>) to discharge and get paid. Waiting longer raises conversion but the clock is ticking.';
  return 'Hold the temperature while A converts to B. Watch purity in the order card.';
}

// ---------- render loop ----------
let last = performance.now();
let uiTimer = 0;
function frame(now: number) {
  const dt = (now - last) / 1000; last = now;
  game.tick(dt);
  blink = Math.floor(now / 400) % 2 === 0;
  view.draw(game, game.paused ? 0 : dt);
  uiTimer += dt;
  if (uiTimer > 0.1) { uiTimer = 0; updateUi(); }
  requestAnimationFrame(frame);
}

function updateUi() {
  const r = game.reactor, c = game.contract;
  $('money').textContent = eur(game.money);
  $('rate').textContent = game.techs ? `+${eur(game.techRate * 60)}/min` : '';
  $('clock').textContent = fmtClock(game.t);
  $('speed').textContent = game.paused ? 'PAUSED' : `${game.speed}×`;
  const ms = $('midiStatus'); ms.textContent = midi.status; ms.className = 'midi' + (midi.connected ? ' ok' : '');
  $('midiLast').textContent = midi.lastMessage ? `Last MIDI: ${midi.lastMessage}` : 'Move any MIDI Mix control to see it here.';
  $('hint').innerHTML = hint();

  const nB = r.x[IX.nB];
  $('readouts').innerHTML = [
    ['Conversion', `${(r.conversion * 100).toFixed(1)} %`],
    ['Selectivity B/(B+C)', `${(r.selectivity * 100).toFixed(1)} %`],
    ['Product B', `${nB.toFixed(3)} mol`],
    ['Reaction heat', `${r.rates.Qrx.toFixed(0)} W`],
    ['To liquid from mantle', `${r.rates.Qh.toFixed(0)} W`],
    ['Loss to room', `${r.rates.Qamb.toFixed(0)} W`],
    ['Energy used', `${(r.x[IX.Eel] / 3.6e6 * 1000).toFixed(1)} Wh`],
    ['Boiled off', `${(r.x[IX.mVap] * 1000).toFixed(0)} g`],
  ].map(([k, v]) => `<div><label>${k}</label><b>${v}</b></div>`).join('');

  const remain = c.deadline - game.elapsed;
  const okB = nB >= c.minB, okP = r.purity >= c.minPurity;
  $('contract').innerHTML = `<h3>Order #${game.contractsDone + 1} · ${c.customer}</h3>
    <div class="contract">
      <div class="row"><span>Product B</span><span class="${okB ? 'ok' : 'no'}">${nB.toFixed(3)} / ≥ ${c.minB.toFixed(2)} mol</span></div>
      <div class="row"><span>Purity B/(A+B+C)</span><span class="${okP ? 'ok' : 'no'}">${(r.purity * 100).toFixed(1)} / ≥ ${(c.minPurity * 100).toFixed(1)} %</span></div>
      <div class="row"><span>Price</span><span>${eur(c.price)} per mol B</span></div>
      <div class="row"><span>Deadline (sim)</span><span class="${remain > 0 ? '' : 'no'}">${remain > 0 ? fmtClock(remain) + ' left' : 'LATE ' + fmtClock(-remain)}</span></div>
      ${game.lastSettlement ? `<div class="row"><span>Last batch</span><span>${eur(game.lastSettlement.revenue)} − feed ${eur(game.lastSettlement.feedCost)} − power ${eur(game.lastSettlement.powerCost)} = <b>${eur(game.lastSettlement.profit)}</b></span></div>` : ''}
    </div>`;

  $('alarms').innerHTML = game.alarms.list().map((a) => `<li class="p${a.def.priority} ${a.acked ? '' : 'unack'}">${a.def.tag} · ${a.def.text}${a.active ? '' : ' (cleared)'}</li>`).join('') || '<li class="p3">No alarms</li>';

  for (const ct of conts) {
    const el = $(`c-${ct.id}`); el.classList.toggle('locked', !ct.unlocked());
    $(`v-${ct.id}`).textContent = ct.fmt();
    const rng = $(`r-${ct.id}`) as HTMLInputElement;
    rng.disabled = !ct.unlocked();
    if (document.activeElement !== rng) rng.value = String(ct.get());
  }
  for (const b of btns) {
    const el = $(`b-${b.id}`) as HTMLButtonElement;
    el.disabled = !b.unlocked();
    el.querySelector('.led')!.classList.toggle('on', b.led());
    midi.led(b.bind, b.unlocked() && b.led());
  }
  renderShop();
  drawTrend($('trend') as HTMLCanvasElement, game);
}

$('reset').addEventListener('click', () => { if ((($('reset') as HTMLButtonElement).dataset.armed) === '1') game.reset(); else { ($('reset') as HTMLButtonElement).dataset.armed = '1'; $('reset').textContent = 'Click again to wipe your save'; } });
setInterval(() => game.save(), 10000);
window.addEventListener('beforeunload', () => { game.save(); midi.allLedsOff(); });

midi.onChange = () => { /* status shown in updateUi */ };
midi.start();
log('Welcome to the lab. Fill the flask, heat it, deliver the order.');
requestAnimationFrame(frame);
