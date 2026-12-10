import { CHEM } from '../sim/thermo';

export interface Contract {
  customer: string;
  minB: number; // agreed amount of product B [mol]; only this much gets paid
  minPurity: number; // B/(A+B+C)
  price: number; // EUR per mol B
}

const CUSTOMERS = [
  'University teaching lab', 'Flavour start-up', 'Coatings R&D', 'Pharma screening group',
  'Agro formulation lab', 'Battery materials team', 'Cosmetics pilot', 'Contract research org',
];

/** Level 1 economics: thin margin. Feed A costs almost as much as product B sells for. */
export const ECON = {
  startMoney: 150, // EUR
  feed: 100, // EUR per mol A (= per litre of 1 M feed)
  power: 0.35 / 3.6e6, // EUR per J (0.35 EUR/kWh)
  disposal: 15, // EUR to get rid of an off-spec batch
};

/** Difficulty ramps with completed orders and reactor size. */
export function makeContract(done: number, Vmax: number, rnd = Math.random): Contract {
  const cap = Vmax * CHEM.CA0; // mol of A that fits in the flask
  const d = Math.min(1, done / 12);
  const frac = 0.35 + 0.4 * d + 0.08 * rnd();
  const minPurity = Math.round((0.85 + 0.1 * d + 0.02 * rnd()) * 100) / 100;
  return {
    customer: CUSTOMERS[Math.floor(rnd() * CUSTOMERS.length)],
    minB: Math.round(frac * cap * 100) / 100,
    minPurity: Math.min(0.97, minPurity),
    price: Math.round(ECON.feed * (1.3 + (minPurity - 0.85))),
  };
}

export interface Settlement {
  delivered: number; // mol B paid for
  surplus: number; // mol B made beyond the agreed amount (given away)
  revenue: number;
  feedCost: number;
  powerCost: number;
  profit: number;
}

/** Customer pays for at most the agreed amount. Purity is checked before this is called. */
export function settle(c: Contract, nB: number, nFed: number, Eel: number): Settlement {
  const delivered = Math.min(nB, c.minB);
  const revenue = delivered * c.price;
  const feedCost = nFed * ECON.feed;
  const powerCost = Eel * ECON.power;
  return { delivered, surplus: Math.max(0, nB - c.minB), revenue, feedCost, powerCost, profit: revenue - feedCost - powerCost };
}
