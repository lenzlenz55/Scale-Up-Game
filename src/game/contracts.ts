import { CHEM } from '../sim/thermo';

export interface Contract {
  customer: string;
  minB: number; // mol of product B
  minPurity: number; // B/(A+B+C)
  price: number; // EUR per mol B
}

const CUSTOMERS = [
  'University teaching lab', 'Flavour start-up', 'Coatings R&D', 'Pharma screening group',
  'Agro formulation lab', 'Battery materials team', 'Cosmetics pilot', 'Contract research org',
];

/** Difficulty ramps with completed contracts and reactor size. */
export function makeContract(done: number, Vmax: number, rnd = Math.random): Contract {
  const cap = Vmax * CHEM.CA0; // mol of A that fits in the flask
  const d = Math.min(1, done / 12);
  const frac = 0.35 + 0.45 * d + 0.08 * rnd();
  const minPurity = Math.round((0.85 + 0.11 * d + 0.02 * rnd()) * 1000) / 1000;
  const price = Math.round(250 * (1 + (minPurity - 0.85) * 6) * (1 + 0.1 * rnd()));
  return {
    customer: CUSTOMERS[Math.floor(rnd() * CUSTOMERS.length)],
    minB: Math.round(frac * cap * 100) / 100,
    minPurity: Math.min(0.98, minPurity),
    price,
  };
}

export const COSTS = {
  feed: 6, // EUR per mol A
  power: 0.35 / 3.6e6, // EUR per J (0.35 EUR/kWh)
};

export interface Settlement {
  revenue: number;
  feedCost: number;
  powerCost: number;
  profit: number;
  onSpec: boolean;
  note: string;
}

export function settle(c: Contract, nB: number, purity: number, nFed: number, Eel: number): Settlement {
  const onSpec = nB >= c.minB && purity >= c.minPurity;
  let revenue = nB * c.price;
  let note = 'On spec. Customer is happy.';
  if (!onSpec) {
    revenue *= 0.25;
    note = nB < c.minB ? 'Too little product: sold as off-spec at 25 %.' : 'Purity below spec: sold as off-spec at 25 %.';
  }
  const feedCost = nFed * COSTS.feed;
  const powerCost = Eel * COSTS.power;
  return { revenue, feedCost, powerCost, profit: revenue - feedCost - powerCost, onSpec, note };
}
