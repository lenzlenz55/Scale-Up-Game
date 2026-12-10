import type { Game } from './game';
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

export interface Line { who: keyof typeof CHARACTERS; text: string; answers?: string[] }

const YES = ['Yes, sounds good'];
const eur = (v: number) => `€${Math.round(v)}`;
const orderText = (g: Game) => `${g.contract.minB.toFixed(2)} mol of product B at ${(g.contract.minPurity * 100).toFixed(0)} % purity`;

/** Opening conversation, shown once. */
export const INTRO: ((g: Game) => Line)[] = [
  () => ({ who: 'sales', text: 'Hi! Charlie, Sales & Marketing, top seller three quarters running! Huge news: I just sold our VERY first batch!', answers: YES }),
  (g) => ({ who: 'sales', text: `They want ${orderText(g)} at ${eur(g.contract.price)} a mol. Feed costs ${eur(ECON.feed)} a litre, so that’s pure profit, basically. It is easy peasy: just throw it in the flask, heat it, and we are getting rich in no time!`, answers: YES }),
  () => ({ who: 'sales', text: `I got us a starting budget of ${eur(ECON.startMoney)}. Don’t spend it all on feed, haha! …Seriously though, don’t.`, answers: YES }),
];

/** Running commentary while a batch is in progress. */
export function workingLine(g: Game): Line {
  const r = g.reactor;
  const need = g.contract.minB; // litres of 1 mol/L feed at full conversion
  if (g.broke && r.V_L < 0.02) return { who: 'sales', text: 'We… are out of money. Completely. I’ll tell the boss it was a market correction. (Open the menu top left to start over.)' };
  if (g.broke) return { who: 'sales', text: 'The pump stopped! We can’t afford any more feed. Make this batch count!' };
  if (g.meetsSpec) return { who: 'sales', text: 'THAT is the stuff! Ship it! (Rec Arm 8 or Space)' };
  if (r.V_L < 0.02) return { who: 'sales', text: `Throw it in the flask! Fader 1 pours the feed. We need ${orderText(g)}.` };
  if (g.ctl.pump > 0.01) return { who: 'sales', text: `Pour, pour, pour! Every drop costs money, though. The customer only pays for ${g.contract.minB.toFixed(2)} mol, so about ${need.toFixed(2)} L should do it.` };
  if (r.V_L > need * 1.25) return { who: 'sales', text: 'That’s… more than they ordered. They won’t pay for the extra. Bonus for the customer, I guess? Very generous of us.' };
  if (r.x[2] + r.x[3] > 0.02 && r.x[3] / (r.x[2] + r.x[3]) > 0.04) return { who: 'sales', text: 'Is it supposed to turn brown? I’m sure brown is fine. Brown is a premium colour.' };
  if (r.T_C < 35 && g.output < 1) return { who: 'sales', text: 'Now heat it! Knob 1. Hotter is faster, faster is richer!' };
  if (r.T_C < 45) return { who: 'sales', text: 'Is it cooking? It doesn’t look like it’s cooking. Can we cook it harder?' };
  return { who: 'sales', text: `Cooking! We need ${orderText(g)}. Is it done yet? How about now?` };
}

export function afterSale(s: Settlement, first: boolean): Line {
  const extra = s.surplus > 0.01 ? ` We made ${s.surplus.toFixed(2)} mol more than they ordered and gave it away for free. Note to self: stop doing that.` : '';
  if (s.profit < 0) return { who: 'sales', text: `They paid ${eur(s.revenue)}, but the feed cost ${eur(s.feedCost)}. So we… lost ${eur(-s.profit)}? That can’t be right. I’ll check the spreadsheet.${extra}`, answers: YES };
  if (first) return { who: 'sales', text: `${eur(s.profit)} profit! Told you, easy peasy! I’ve opened the equipment shop for you. Buy something shiny.${extra}`, answers: YES };
  return { who: 'sales', text: `Ka-ching! ${eur(s.profit)} profit.${extra} And I already sold the next one!`, answers: YES };
}

export function offSpecLine(g: Game): Line {
  return {
    who: 'sales',
    text: `The customer wants ${(g.contract.minPurity * 100).toFixed(0)} % purity and this is ${(g.reactor.purity * 100).toFixed(1)} %. They won’t take it. Can it still get better, or do we pay ${eur(ECON.disposal)} to have it disposed of?`,
    answers: ['Keep cooking', `Dispose of it (${eur(ECON.disposal)})`],
  };
}

export function disposedLine(loss: number): Line {
  return { who: 'sales', text: `Gone. That batch cost us ${eur(loss)} in total. Let’s never speak of it again. The customer still wants their product, by the way!`, answers: YES };
}
