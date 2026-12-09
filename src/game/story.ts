import type { Game } from './game';
import type { Settlement } from './contracts';

/**
 * Characters that lead through the game. Each line either waits for the player's
 * answer (`answers`) or stays on screen as guidance while you play (no answers).
 */
export interface Character { id: string; name: string; role: string; initials: string; color: string }

export const CHARACTERS: Record<string, Character> = {
  sales: { id: 'sales', name: 'Charlie', role: 'Sales & Marketing', initials: 'CH', color: '#f2a93b' },
};

export interface Line { who: keyof typeof CHARACTERS; text: string; answers?: string[] }

const YES = ['Yes, sounds good'];
const molText = (g: Game) => `${g.contract.minB.toFixed(2)} mol of product B at ${(g.contract.minPurity * 100).toFixed(0)} % purity`;

/** Opening conversation, shown once. */
export const INTRO: ((g: Game) => Line)[] = [
  () => ({ who: 'sales', text: 'Hi! Charlie, Sales & Marketing. Great news: I just sold our very first batch!', answers: YES }),
  (g) => ({ who: 'sales', text: `The customer wants ${molText(g)}. It is easy peasy: just throw it in the flask, heat it, and we are getting rich in no time!`, answers: YES }),
];

/** Guidance line while a batch is in progress. */
export function workingLine(g: Game): Line {
  const r = g.reactor;
  if (g.meetsSpec) return { who: 'sales', text: 'That looks like the real stuff! Ship it (Rec Arm 8 or Space) and let’s get paid.' };
  if (r.V_L < 0.02) return { who: 'sales', text: `Throw it in the flask! Push Fader 1 to pour in the feed. We need ${molText(g)}.` };
  if (r.T_C < 35 && g.output < 1) return { who: 'sales', text: 'Now heat it! Turn Knob 1 up.' };
  return { who: 'sales', text: `Cooking… we need ${molText(g)}. Is it done yet?` };
}

/** Reaction to a sale. */
export function afterSale(s: Settlement, first: boolean): Line {
  if (!s.onSpec) return { who: 'sales', text: `Hmm. The customer says it’s off spec and only paid 25 % (€${s.revenue.toFixed(0)}). Let’s just try again, I’m sure it’s easy.`, answers: YES };
  if (first) return { who: 'sales', text: `€${s.profit.toFixed(0)} profit! Told you, easy peasy. Spend some of it on equipment, and I’ll go sell the next batch.`, answers: YES };
  return { who: 'sales', text: `Another happy customer: €${s.profit.toFixed(0)} profit. I already sold the next one!`, answers: YES };
}
