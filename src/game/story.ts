import { SHOP_AFTER, type Game, type Flask } from './game';
import type { Settlement } from './contracts';
import { ECON } from './contracts';

/**
 * Characters that lead through the game. All of them are a bit over the top.
 * A line with `answers` waits for the player; without, it is running commentary.
 */
export interface Character { id: string; name: string; role: string; initials: string; color: string }

export const CHARACTERS: Record<string, Character> = {
  sales: { id: 'sales', name: 'Charlie', role: 'Sales & Marketing', initials: 'CH', color: '#f2a93b' },
};

/** `amount`: the player picks a number (master fader / slider) before answering. */
export interface Line { who: keyof typeof CHARACTERS; text: string; answers?: string[]; amount?: { min: number; max: number; step: number; value: number } }

const YES = ['Yes, sounds good'];
const eur = (v: number) => `€${Math.round(v)}`;
const orderText = (f: Flask) => `${f.contract.minB.toFixed(2)} mol of product B at ${(f.contract.minPurity * 100).toFixed(0)} % purity`;

/** Opening conversation, shown once. */
export const INTRO: ((g: Game) => Line)[] = [
  () => ({ who: 'sales', text: 'Hi! Charlie, Sales & Marketing, top seller three quarters running! Huge news: I just sold our VERY first batch!', answers: YES }),
  (g) => ({ who: 'sales', text: `They want ${orderText(g.flasks[0])} at ${eur(ECON.price)} a mol. Feed costs ${eur(ECON.feed)} a litre, so that’s pure profit, basically. It is easy peasy: just throw it in the flask, heat it, and we are getting rich in no time!`, answers: YES }),
  () => ({ who: 'sales', text: `I got us a starting budget of ${eur(ECON.startMoney)}. Don’t spend it all on feed, haha! …Seriously though, don’t.`, answers: YES }),
];

/** Running commentary while batches are in progress. Talks about the flask that needs it most. */
export function workingLine(g: Game): Line {
  const many = g.flasks.length > 1;
  const name = (f: Flask) => (many ? `Flask ${f.index + 1}: ` : '');
  if (g.broke && g.flasks.every((f) => f.empty)) return { who: 'sales', text: 'We\u2026 are out of money. Completely. I\u2019ll tell the boss it was a market correction. (Open the menu top left to start over.)' };
  if (g.broke) return { who: 'sales', text: 'The feed valves are locked! We can\u2019t afford any more feed. Make these batches count!' };
  const ready = g.flasks.find((f) => f.meetsSpec);
  if (ready) return { who: 'sales', text: `${name(ready)}THAT is the stuff! Ship it! (Rec Arm ${ready.index + 1} or ${ready.index ? ready.index + 1 : 'Space'})` };
  const lines = g.flasks.map((f) => [f, flaskLine(f)] as const);
  // prefer the flask that needs a hand (empty or idle), otherwise the first
  const pick = lines.find(([f]) => f.empty) ?? lines[0];
  return { who: 'sales', text: name(pick[0]) + pick[1] };
}

function flaskLine(f: Flask): string {
  const r = f.reactor;
  const need = f.contract.minB; // litres of 1 mol/L feed at full conversion
  if (f.empty && f.ctl.pump < 0.01) return `Throw it in the flask! Fader ${f.index + 1} opens the feed valve. We need ${orderText(f)}.`;
  if (f.ctl.pump > 0.01) return `Pour, pour, pour! Every drop costs money, though. The customer only pays for ${f.contract.minB.toFixed(2)} mol, so about ${need.toFixed(2)} L should do it.`;
  if (r.V_L > need * 1.25) return 'That\u2019s\u2026 more than they ordered. They won\u2019t pay for the extra. Bonus for the customer, I guess? Very generous of us.';
  if (r.x[2] + r.x[3] > 0.02 && r.x[3] / (r.x[2] + r.x[3]) > 0.04) return 'Is it supposed to turn brown? I\u2019m sure brown is fine. Brown is a premium colour.';
  if (r.T_C < 35 && f.output < 1) return `Now heat it! Top knob of strip ${f.index + 1}. Hotter is faster, faster is richer!`;
  if (r.T_C < 45) return 'Is it cooking? It doesn\u2019t look like it\u2019s cooking. Can we cook it harder?';
  return `Cooking! We need ${orderText(f)}. Is it done yet? How about now?`;
}

/** How many times Charlie warns about overheating / wasting before trusting you. */
export const TUTORIAL_REPEATS = 3;
export const HOT_LIMIT = 60; // degC, Charlie starts worrying

const HOT_LINES = [
  'WHOA, whoa, whoa! Over 60 \u00b0C! I can smell it burning from here. I\u2019m no chemist, but I don\u2019t think you\u2019re doing it right.',
  'It\u2019s getting hot again! Remember the brown stuff? The customers really don\u2019t like the brown stuff.',
  'Hot, hot, HOT! Last time I say it, promise: above 60 \u00b0C we\u2019re cooking our own profit.',
];
export function hotLine(f: Flask, n: number, many: boolean): Line {
  return { who: 'sales', text: (many ? `Flask ${f.index + 1}: ` : '') + HOT_LINES[Math.min(n, HOT_LINES.length - 1)], answers: YES };
}

/**
 * Reaction to a sale. `interrupt` says whether it needs an answer (early game,
 * losses, waste lessons) or just passes by while you keep playing.
 */
export function saleRemark(s: Settlement, done: number, wasteWarnings: number): { line: Line; interrupt: boolean; warnedWaste: boolean } {
  const wasted = s.surplus > 0.01 && wasteWarnings < TUTORIAL_REPEATS;
  const line = afterSale(s, done, wasted);
  const interrupt = done <= SHOP_AFTER || s.profit < 0 || wasted;
  if (!interrupt) delete line.answers;
  return { line, interrupt, warnedWaste: wasted };
}

export function afterSale(s: Settlement, done: number, mentionWaste = true): Line {
  const extra = mentionWaste && s.surplus > 0.01 ? ` We made ${s.surplus.toFixed(2)} mol more than they ordered and gave it away for free. Note to self: stop doing that.` : '';
  if (s.profit < 0) return { who: 'sales', text: `They paid ${eur(s.revenue)}, but the feed cost ${eur(s.feedCost)}. So we\u2026 lost ${eur(-s.profit)}? That can\u2019t be right. I\u2019ll check the spreadsheet.${extra}`, answers: YES };
  if (done === SHOP_AFTER) return { who: 'sales', text: `${eur(s.profit)} profit! Two batches, two happy customers! You know what\u2019s better than one flask? TWO flasks! Twice the batches, twice the money! I\u2019ve opened the equipment shop.${extra}`, answers: YES };
  if (done === 1) return { who: 'sales', text: `${eur(s.profit)} profit! Told you, easy peasy! One more and we\u2019re ready to expand. I already sold the next one!${extra}`, answers: YES };
  const bank = s.repaid && s.repaid > 0.5 ? ` The bank took ${eur(s.repaid)} of it for the loan.` : '';
  return { who: 'sales', text: `Ka-ching! ${eur(s.profit)} profit.${extra}${bank} And I already sold the next one!`, answers: YES };
}

export function offSpecLine(f: Flask): Line {
  return {
    who: 'sales',
    text: `Flask ${f.index + 1}: the customer wants ${(f.contract.minPurity * 100).toFixed(0)} % purity and this is ${(f.reactor.purity * 100).toFixed(1)} %. They won\u2019t take it. Can it still get better, or do we pay ${eur(ECON.disposal)} to have it disposed of?`,
    answers: ['Keep cooking', `Dispose of it (${eur(ECON.disposal)})`],
  };
}

export function disposedLine(loss: number): Line {
  return { who: 'sales', text: `Gone. That batch cost us ${eur(loss)} in total. Let\u2019s never speak of it again. The customer still wants their product, by the way!`, answers: YES };
}

export const TWIN_LINE: Line = { who: 'sales', text: 'Flask number two! It\u2019s on strip 2 of your mixer: Fader 2 opens its valve, the top knob heats, Rec Arm 2 sells. I already sold a batch for it, obviously.', answers: YES };

export function hopelessLine(f: Flask): Line {
  return {
    who: 'sales',
    text: `Bad news from flask ${f.index + 1}. I asked the lab: there\u2019s so much brown stuff in there that even if we topped it up to the brim with fresh feed, it could never reach ${(f.contract.minPurity * 100).toFixed(0)} % purity again. It has to go. ${eur(ECON.disposal)} for disposal. I\u2019ll call it a \u201clearning investment\u201d.`,
    answers: YES,
  };
}

export function loanOffer(g: Game): Line {
  const owed = g.debt > 1 ? ` (We already owe them ${eur(g.debt)}, but who\u2019s counting.)` : '';
  return {
    who: 'sales',
    text: `Okay, don\u2019t panic. Okay, I\u2019m panicking a little. We\u2019re broke and the flasks aren\u2019t ready to sell. BUT: I know a guy. He\u2019ll fund us at a very reasonable ${(ECON.interest * 100).toFixed(0)} % interest, paid back from our sales. How much do we need? (Master fader picks the amount.)${owed}`,
    answers: ['Take the loan', 'No thanks'],
    amount: { min: 10, max: ECON.loanMax, step: 10, value: 100 },
  };
}

export function loanTaken(amount: number): Line {
  return { who: 'sales', text: `Done! ${eur(amount)} in the bank. We owe ${eur(amount * (1 + ECON.interest))}. They take ${(ECON.repayShare * 100).toFixed(0)} % of every sale until it\u2019s paid back. Now let\u2019s make some product!`, answers: YES };
}

export const LOAN_DECLINED: Line = { who: 'sales', text: 'Your call, boss. If you change your mind, the \u201cAsk Charlie for funding\u201d button is up top.', answers: YES };
