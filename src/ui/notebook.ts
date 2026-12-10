import { CHEM, WATER, arrhenius, toC, toK } from '../sim/thermo';
import { ECON } from '../game/contracts';

/**
 * The lab notebook: background on feed, reactions and product, computed from the
 * live model data. Not needed to play, but knowing it gives you an edge.
 */
export function notebookHtml(): string {
  const k1 = (T: number) => arrhenius(CHEM.k1ref, CHEM.Ea1, CHEM.Tref, toK(T));
  const k2 = (T: number) => arrhenius(CHEM.k2ref, CHEM.Ea2, CHEM.Tref, toK(T));
  const fmtTime = (s: number) => (s < 120 ? `${s.toFixed(0)} s` : s < 7200 ? `${(s / 60).toFixed(0)} min` : `${(s / 3600).toFixed(0)} h`);
  const rows = [30, 40, 50, 55, 60, 65, 70, 75, 80, 90].map((T) => {
    const t99 = Math.log(100) / k1(T);
    const loss10 = (1 - Math.exp(-k2(T) * 600)) * 100;
    const ok = t99 < 30 * 60 && loss10 < 3;
    return `<tr class="${ok ? 'good' : loss10 > 10 ? 'bad' : ''}"><td>${T} °C</td><td>${fmtTime(Math.LN2 / k1(T))}</td><td>${fmtTime(t99)}</td><td>${loss10 < 0.1 ? '< 0.1' : loss10.toFixed(1)} %</td></tr>`;
  }).join('');
  const dTad = (CHEM.CA0 * -CHEM.dH1) / (WATER.rho * WATER.cp);
  return `
  <h2>Lab notebook</h2>
  <p class="sub">Everything we know about this process. You don't need it to play, but it helps.</p>
  <h3>Feed</h3>
  <ul>
    <li>Reactant <b>A</b> dissolved in water, ${(CHEM.CA0 / 1000).toFixed(1)} mol/L, delivered at ${toC(CHEM.Tfeed).toFixed(0)} °C.</li>
    <li>Costs €${ECON.feed.toFixed(0)} per litre (= per mol of A). You pay as it flows into the flask.</li>
    <li>Cold feed cools the flask: every litre you add has to be heated up too.</li>
  </ul>
  <h3>Reactions</h3>
  <ul>
    <li><b>A → B</b> (wanted). First order, activation energy ${(CHEM.Ea1 / 1e3).toFixed(0)} kJ/mol: about 2× faster for every 10 °C.
      Releases ${(-CHEM.dH1 / 1e3).toFixed(0)} kJ/mol, enough to heat a full batch by ~${dTad.toFixed(0)} °C on its own.</li>
    <li><b>B → C</b> (unwanted follow-up). Activation energy ${(CHEM.Ea2 / 1e3).toFixed(0)} kJ/mol, so it is almost asleep when cool but wakes up
      very steeply with temperature. It destroys product you already made. C is brown.</li>
    <li>Water boils at 100 °C: above that the heat only evaporates solvent.</li>
  </ul>
  <table class="nb">
    <thead><tr><th>Temperature</th><th>A→B half-life</th><th>99 % of A converted</th><th>B lost per 10 min</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="sub">Green rows: fast enough and gentle on the product.</p>
  <h3>Product</h3>
  <ul>
    <li><b>B</b>, sold at €${ECON.price.toFixed(0)} per mol, but only up to the amount the customer ordered.</li>
    <li>Purity = B / (A + B + C). Unreacted A and the brown C both count against you.</li>
    <li>Off-spec batches cannot be sold. Disposal costs €${ECON.disposal.toFixed(0)}.</li>
  </ul>
  <h3>Equipment</h3>
  <ul>
    <li>The heating mantle has its own heat capacity: it keeps heating for a while after you turn it down.</li>
    <li>An uncovered mantle cannot pass its heat to the liquid and runs very hot.</li>
  </ul>`;
}
