import './style.css';
import { Game, SPEEDS, type Flask } from './game/game';
import { MidiMix, MIX, bindKey, type Binding } from './midi/midimix';
import { ReactorView } from './ui/reactorView';
import { drawTrend } from './ui/trend';
import { coinBurst } from './ui/fx';
import { notebookHtml } from './ui/notebook';
import { UPGRADES, upgradeCost, type UpgradeId } from './game/equipment';
import { ECON } from './game/contracts';
import { BALANCE, toKnob, toValue, saveBalance, resetBalance, snapshot } from './game/balance';
import { IX } from './sim/units/BenchReactor';
import { CHARACTERS, INTRO, workingLine, offSpecLine, disposedLine, hopelessLine, TWIN_LINE, saleRemark, hotLine, HOT_LIMIT, TUTORIAL_REPEATS, loanOffer, loanTaken, LOAN_DECLINED, type Line } from './game/story';

const $ = (id: string) => document.getElementById(id)!;
const eur = (v: number) => { const x = Math.abs(v) < 0.05 ? 0 : v; return `${x < 0 ? '−' : ''}€${Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: Math.abs(x) < 100 ? 1 : 0 })}`; };
const game = new Game();
const midi = new MidiMix();
const view = new ReactorView($('reactor') as HTMLCanvasElement);
const DEV_KEY = 'scaleup.dev';
let dev = localStorage.getItem(DEV_KEY) === '1';

// ---------- dialogue ----------
/** A line that waits for an answer pauses the simulation. */
let pending: Line | null = null;
let onAnswer: ((i: number) => void) | null = null;

function ask(line: Line, then: (i: number) => void = () => {}) { pending = line; onAnswer = then; dlgSig = ''; renderDialogue(); }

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

/** A passing remark: shown for a few seconds, the game keeps running. */
let remark: { line: Line; until: number } | null = null;
function say(line: Line, seconds = 4) { remark = { line, until: performance.now() + seconds * 1000 }; }

let dlgSig = '';
function renderDialogue() {
  if (remark && performance.now() > remark.until) remark = null;
  const line = pending ?? remark?.line ?? workingLine(game);
  const sig = line.text + (pending ? '!' : '');
  if (sig === dlgSig) return;
  dlgSig = sig;
  const c = CHARACTERS[line.who];
  const el = $('dialogue');
  el.className = 'dialogue' + (pending ? ' ask' : '');
  el.innerHTML = `<div class="avatar" style="background:${c.color}">${c.initials}</div>
    <div><div class="who"><b>${c.name}</b> · ${c.role}</div><div class="text">${line.text}</div>
    ${line.amount ? `<div class="amount"><input type="range" id="dlgAmt" min="${line.amount.min}" max="${line.amount.max}" step="${line.amount.step}" value="${line.amount.value}" /> <b id="dlgAmtV">€${line.amount.value}</b></div>` : ''}
    ${line.answers ? line.answers.map((a, i) => `<button class="${i ? '' : 'primary'}" data-answer="${i}">${a} <small>(${i ? 'Mute 8 / X' : 'Rec Arm 8 / Space'})</small></button>`).join(' ') : ''}</div>`;
  el.querySelectorAll<HTMLElement>('[data-answer]').forEach((b) => b.addEventListener('click', () => answer(Number(b.dataset.answer))));
  const amt = document.getElementById('dlgAmt') as HTMLInputElement | null;
  amt?.addEventListener('input', () => setAmount(parseFloat(amt.value)));
}

/** Choose the number in a dialogue (loan size): slider or MIDI master fader. */
function setAmount(v: number) {
  const a = pending?.amount;
  if (!a) return;
  a.value = Math.round(Math.min(a.max, Math.max(a.min, v)) / a.step) * a.step;
  const r = document.getElementById('dlgAmt') as HTMLInputElement | null;
  if (r && document.activeElement !== r) r.value = String(a.value);
  const t = document.getElementById('dlgAmtV');
  if (t) t.textContent = `€${a.value}`;
}

function offerLoan() {
  if (pending) return;
  wasBroke = true; // one offer per time we go broke
  const line = loanOffer(game);
  ask(line, (i) => {
    if (i === 0) { game.takeLoan(line.amount!.value); coinBurst(view.flaskPagePos(0), $('money'), line.amount!.value); ask(loanTaken(line.amount!.value)); }
    else ask(LOAN_DECLINED);
  });
}

function sell(f: Flask | undefined) {
  if (pending) { answer(0); return; }
  if (!f || f.empty) return;
  if (!f.pureEnough) {
    ask(offSpecLine(f), (i) => { if (i === 1) ask(disposedLine(game.dispose(f))); });
    return;
  }
  const from = view.flaskPagePos(f.index);
  const s = game.sell(f);
  if (!s) return;
  view.saleFlash(f.index);
  coinBurst(from, $('money'), s.profit);
  const r = saleRemark(s, game.contractsDone, game.hints.waste);
  if (r.warnedWaste) { game.hints.waste++; game.save(); }
  if (r.interrupt) setTimeout(() => ask(r.line), 900); // let the coins land first
  else say(r.line);
}

// ---------- controls: one place maps hardware to game ----------
interface Cont { id: string; name: string; map: string; bind: Binding; get: () => number; set: (v: number) => void; fmt: () => string; unlocked: () => boolean; group: string }
interface Btn { id: string; name: string; map: string; bind: Binding; press: () => void; led: () => boolean; unlocked: () => boolean; key: string; hidden?: boolean; group: string }

const MAX_FLASKS = 2;
const flask = (i: number) => game.flasks[i];
const has = (i: number) => i < game.flasks.length;
const changeSpeed = (d: number) => { game.speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, game.speedIdx + d)); };
const KEYS = [{ up: '↑', down: '↓', hot: '→', cold: '←', sell: 'Space' }, { up: 'W', down: 'S', hot: 'D', cold: 'A', sell: '2' }];

const conts: Cont[] = [];
const btns: Btn[] = [];
for (let i = 0; i < MAX_FLASKS; i++) {
  const s = i + 1, group = `Flask ${s}`;
  conts.push(
    { id: `pump${s}`, group, name: 'Feed valve', map: `Fader ${s}`, bind: MIX.fader(s), get: () => flask(i).ctl.pump, set: (v) => (flask(i).ctl.pump = v), fmt: () => `${(flask(i).ctl.pump * 100).toFixed(0)} %`, unlocked: () => has(i) },
    { id: `heater${s}`, group, name: 'Heater', map: `Knob ${s} top`, bind: MIX.knob(s, 0), get: () => flask(i).ctl.heater, set: (v) => (flask(i).ctl.heater = v), fmt: () => `${(flask(i).ctl.heater * 100).toFixed(0)} %${flask(i).ctl.auto ? ' (AUTO)' : ''}`, unlocked: () => has(i) },
    { id: `sp${s}`, group, name: 'Setpoint', map: `Knob ${s} middle`, bind: MIX.knob(s, 1), get: () => (flask(i).ctl.setpoint - 20) / 90, set: (v) => (flask(i).ctl.setpoint = Math.round((20 + 90 * v) * 2) / 2), fmt: () => `${flask(i).ctl.setpoint.toFixed(1)} °C`, unlocked: () => has(i) && game.hasController },
    { id: `stir${s}`, group, name: 'Stirrer', map: `Knob ${s} bottom`, bind: MIX.knob(s, 2), get: () => flask(i).ctl.stir, set: (v) => (flask(i).ctl.stir = v), fmt: () => `${Math.round(flask(i).ctl.stir * 1200)} rpm`, unlocked: () => has(i) && !!game.owned.stirrer },
  );
  btns.push(
    { id: `sell${s}`, group, name: `Sell flask ${s}`, map: `Rec Arm ${s}`, key: KEYS[i].sell, bind: MIX.recArm(s), press: () => sell(flask(i)), led: () => has(i) && flask(i).meetsSpec, unlocked: () => has(i) },
    { id: `auto${s}`, group, name: 'AUTO / MAN', map: `Mute ${s}`, key: '', bind: MIX.mute(s), press: () => game.setAuto(flask(i), !flask(i).ctl.auto), led: () => has(i) && flask(i).ctl.auto, unlocked: () => has(i) && game.hasController },
  );
}
conts.push(
  { id: 'kp', group: 'PID tuning', name: 'Gain Kp', map: 'Knob 4 top', bind: MIX.knob(4, 0), get: () => game.tune.kp, set: (v) => (game.tune.kp = v), fmt: () => `${game.Kp.toFixed(1)} %/K`, unlocked: () => game.hasPID },
  { id: 'ti', group: 'PID tuning', name: 'Integral Ti', map: 'Knob 4 middle', bind: MIX.knob(4, 1), get: () => game.tune.ti, set: (v) => (game.tune.ti = v), fmt: () => `${game.Ti.toFixed(0)} s`, unlocked: () => game.hasPID },
  { id: 'td', group: 'PID tuning', name: 'Derivative Td', map: 'Knob 4 bottom', bind: MIX.knob(4, 2), get: () => game.tune.td, set: (v) => (game.tune.td = v), fmt: () => `${game.Td.toFixed(0)} s`, unlocked: () => game.hasPID },
);
btns.push(
  { id: 'ans1', group: '', name: 'Answer 1', map: 'Rec Arm 8', key: '', bind: MIX.recArm(8), press: () => answer(0), led: () => !!pending, unlocked: () => true, hidden: true },
  { id: 'ans2', group: '', name: 'Answer 2', map: 'Mute 8', key: 'X', bind: MIX.mute(8), press: () => answer(1), led: () => (pending?.answers?.length ?? 0) > 1, unlocked: () => true, hidden: true },
  { id: 'slower', group: '', name: 'Slower', map: 'Bank ◀', key: '[', bind: MIX.bankLeft, press: () => changeSpeed(-1), led: () => false, unlocked: () => true, hidden: true },
  { id: 'faster', group: '', name: 'Faster', map: 'Bank ▶', key: ']', bind: MIX.bankRight, press: () => changeSpeed(1), led: () => false, unlocked: () => true, hidden: true },
  { id: 'pause', group: '', name: 'Pause', map: 'Solo', key: 'P', bind: MIX.solo, press: () => (game.paused = !game.paused), led: () => game.paused, unlocked: () => true, hidden: true },
);

// MIDI learn overrides
const MAP_KEY = 'scaleup.midimap.v2';
const overrides: Record<string, Binding> = JSON.parse(localStorage.getItem(MAP_KEY) ?? '{}');
for (const c of [...conts, ...btns]) if (overrides[c.id]) c.bind = overrides[c.id];

function bindAll() {
  midi.clearHandlers();
  for (const c of conts) midi.onCC(c.bind, (v) => { if (c.unlocked()) c.set(v); });
  for (const b of btns) midi.onNote(b.bind, () => { if (b.unlocked()) b.press(); });
  midi.onCC(MIX.master, (x) => { const a = pending?.amount; if (a) setAmount(a.min + (a.max - a.min) * x); });
  for (const p of BALANCE) {
    const b = p.ctl === 'fader' ? MIX.fader(p.strip) : MIX.knob(p.strip, p.ctl);
    midi.onCC(b, (x) => { if (dev) { p.set(toValue(p, x)); onBalanceChange(); } });
  }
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
  const groups = [...new Set([...visC.map((c) => c.group), ...visB.map((b) => b.group)])];
  controlsEl.innerHTML = groups.map((gname) => `<div class="cgroup"><div class="gname">${gname}</div>` +
    visC.filter((c) => c.group === gname).map((c) => `
    <div class="ctl" id="c-${c.id}">
      <span class="name">${c.name}</span><span class="val" id="v-${c.id}"></span>
      <span class="map">${c.map} <button class="learn" data-learn="${c.id}" title="MIDI learn: click, then move a control">learn</button></span><span></span>
      <input type="range" min="0" max="1" step="0.005" id="r-${c.id}" />
    </div>`).join('') +
    `<div class="btnrow">${visB.filter((b) => b.group === gname).map((b) => `<button id="b-${b.id}"><span class="led"></span>${b.name} <small>(${b.map}${b.key ? ` · <kbd>${b.key}</kbd>` : ''})</small></button>`).join('')}</div></div>`).join('');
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
  if (!($('nb') as HTMLElement).hidden) { if (e.key === 'Escape') ($('nb') as HTMLElement).hidden = true; return; }
  const step = e.shiftKey ? 0.01 : 0.05;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  const nudge = (i: number, what: 'pump' | 'heater', d: number) => { if (has(i)) flask(i).ctl[what] = clamp(flask(i).ctl[what] + d); };
  switch (k) {
    case 'ArrowUp': nudge(0, 'pump', step); break;
    case 'ArrowDown': nudge(0, 'pump', -step); break;
    case 'ArrowRight': nudge(0, 'heater', step); break;
    case 'ArrowLeft': nudge(0, 'heater', -step); break;
    case 'W': nudge(1, 'pump', step); break;
    case 'S': nudge(1, 'pump', -step); break;
    case 'D': nudge(1, 'heater', step); break;
    case 'A': nudge(1, 'heater', -step); break;
    case ' ': case 'Enter': sell(flask(0)); break;
    case '2': sell(flask(1)); break;
    default: {
      const b = btns.find((x) => x.key && x.key.toUpperCase() === k);
      if (b && b.unlocked()) b.press(); else return;
    }
  }
  e.preventDefault();
});

// ---------- shop (opens after the first sales) ----------
let shopSig = '';
function renderShop() {
  ($('shopCard') as HTMLElement).hidden = !game.shopUnlocked;
  if (!game.shopUnlocked) return;
  const sig = JSON.stringify([game.owned, UPGRADES.map((u) => [upgradeCost(u, game.owned), game.money >= upgradeCost(u, game.owned)])]);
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
    if (game.buy(id)) { view.celebrate(id); if (id === 'twin') ask(TWIN_LINE); }
  }));
}

// ---------- balance knobs (developer mode) ----------
let balSig = '';
function renderBalance() {
  ($('balanceCard') as HTMLElement).hidden = !dev;
  if (!dev) return;
  const sig = BALANCE.map((p) => p.get()).join();
  if (sig === balSig) return;
  balSig = sig;
  if (!$('balance').children.length) {
    $('balance').innerHTML = BALANCE.map((p) => `<div class="bp"><span>${p.label}</span><b id="bv-${p.id}"></b>
      <span class="map">Strip ${p.strip} ${p.ctl === 'fader' ? 'fader' : ['top', 'middle', 'bottom'][p.ctl] + ' knob'}</span><span></span>
      <input type="range" min="0" max="1" step="0.002" id="br-${p.id}" /></div>`).join('');
    for (const p of BALANCE) $(`br-${p.id}`).addEventListener('input', (e) => { p.set(toValue(p, parseFloat((e.target as HTMLInputElement).value))); onBalanceChange(); });
  }
  for (const p of BALANCE) {
    $(`bv-${p.id}`).textContent = p.fmt(p.get());
    const r = $(`br-${p.id}`) as HTMLInputElement;
    if (document.activeElement !== r) r.value = String(toKnob(p, p.get()));
  }
  ($('balText') as HTMLTextAreaElement).value = JSON.stringify(snapshot());
}
function onBalanceChange() { game.applyParams(); saveBalance(); shopSig = ''; }
$('balCopy').addEventListener('click', async () => {
  const t = JSON.stringify(snapshot());
  try { await navigator.clipboard.writeText(t); $('balCopy').textContent = 'Copied!'; } catch { ($('balText') as HTMLTextAreaElement).select(); }
  setTimeout(() => ($('balCopy').textContent = 'Copy numbers'), 1500);
});
$('balReset').addEventListener('click', () => { resetBalance(); onBalanceChange(); });

// ---------- lab notebook ----------
$('loanBtn').addEventListener('click', offerLoan);
$('nbOpen').addEventListener('click', () => { $('nbBody').innerHTML = notebookHtml(); ($('nb') as HTMLElement).hidden = false; });
$('nbClose').addEventListener('click', () => (($('nb') as HTMLElement).hidden = true));
$('nb').addEventListener('click', (e) => { if (e.target === $('nb')) ($('nb') as HTMLElement).hidden = true; });

// ---------- render loop ----------
let last = performance.now();
let uiTimer = 0;
let wasBroke = false;
/** Flasks that already triggered the hot warning and have not cooled down since. */
const hotArmed = new Set<number>();
function frame(now: number) {
  const dt = (now - last) / 1000; last = now;
  if (!pending) game.tick(dt);
  view.draw(game, game.paused || pending ? 0 : dt);
  uiTimer += dt;
  if (uiTimer > 0.1) { uiTimer = 0; updateUi(); }
  requestAnimationFrame(frame);
}

function updateUi() {
  $('money').textContent = eur(game.money);
  $('rate').textContent = game.techs ? `+${eur(game.techRate * 60)}/min` : '';
  const ms = $('midiStatus'); ms.textContent = midi.status; ms.className = 'midi' + (midi.connected ? ' ok' : '');
  $('footer').innerHTML = `Speed ${game.paused ? 'PAUSED' : game.speed + '×'} · Bank ◀ ▶ or <kbd>[</kbd> <kbd>]</kbd> to change, Solo or <kbd>P</kbd> to pause · Keyboard flask 1: <kbd>↑</kbd><kbd>↓</kbd> feed, <kbd>←</kbd><kbd>→</kbd> heater` +
    (game.flasks.length > 1 ? ' · flask 2: <kbd>W</kbd><kbd>S</kbd> feed, <kbd>A</kbd><kbd>D</kbd> heater' : '') +
    (midi.lastMessage ? ` · Last MIDI: ${midi.lastMessage}` : '');
  // out of money: Charlie offers funding (once each time we go broke)
  if (game.broke && !wasBroke && !pending) offerLoan();
  if (!pending) wasBroke = game.broke;
  $('loanBtn').hidden = !game.broke;
  $('debt').textContent = game.debt > 0.5 ? `Debt ${eur(game.debt)}` : '';
  // early game: Charlie warns when a flask gets too hot (a few times, re-armed after cooling)
  if (!pending && game.hints.hot < TUTORIAL_REPEATS) {
    const hot = game.flasks.find((f) => !f.empty && f.reactor.T_C > HOT_LIMIT && !hotArmed.has(f.index));
    if (hot) { hotArmed.add(hot.index); ask(hotLine(hot, game.hints.hot, game.flasks.length > 1)); game.hints.hot++; game.save(); }
  }
  for (const f of game.flasks) if (f.reactor.T_C < HOT_LIMIT - 5 || f.empty) hotArmed.delete(f.index);
  // a batch that can never reach spec any more: Charlie calls it
  if (!pending) {
    const lost = game.flasks.find((f) => f.hopeless);
    if (lost) ask(hopelessLine(lost), () => ask(disposedLine(game.dispose(lost))));
  }
  renderDialogue();

  $('contract').innerHTML = `<h3>Orders · ${eur(ECON.price)} per mol B</h3>` + game.flasks.map((f) => {
    const c = f.contract, r = f.reactor, nB = r.x[IX.nB];
    const okB = nB >= c.minB, okP = r.purity >= c.minPurity;
    return `<div class="fl">${game.flasks.length > 1 ? `Flask ${f.index + 1} · ` : ''}${c.customer}</div>
      <div class="row"><span>Product B</span><span class="${okB ? 'ok' : 'no'}">${nB.toFixed(2)} / ${c.minB.toFixed(2)} mol</span></div>
      <div class="row"><span>Purity</span><span class="${okP ? 'ok' : 'no'}">${(r.purity * 100).toFixed(1)} / ${(c.minPurity * 100).toFixed(0)} %</span></div>`;
  }).join('');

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
  renderBalance();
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
const devBox = $('mDev') as HTMLInputElement;
devBox.checked = dev;
const syncDev = () => { dev = devBox.checked; ($('devPanel') as HTMLElement).hidden = !dev; localStorage.setItem(DEV_KEY, dev ? '1' : '0'); balSig = ''; };
devBox.addEventListener('change', syncDev); syncDev();

setInterval(() => game.save(), 10000);
window.addEventListener('beforeunload', () => { game.save(); midi.allLedsOff(); });
midi.start();
nextIntro();
requestAnimationFrame(frame);
