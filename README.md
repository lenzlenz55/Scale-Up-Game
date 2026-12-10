# Scale Up

A chemical-engineering simulator game played on an **Akai MIDI Mix**. Start with a
1 L flask on a heating mantle, deliver customer orders, and reinvest the money in
equipment until you can afford a pilot plant. Later levels add tanks, heat
exchangers, filtration, distillation and finally whole integrated plants.

## Play

**Online:** see the GitHub Pages link in the repo's About box (Chrome or Edge, because Safari has no Web MIDI).

**On your Mac:**

```bash
# once: install Node.js 20+ (e.g. `brew install node`)
git clone https://github.com/lenzlenz55/Scale-Up-Game.git
cd Scale-Up-Game
npm install
npm run dev        # then open the printed http://localhost:5173 in Chrome
```

Plug the MIDI Mix in before or after loading the page; Chrome asks once for MIDI permission.
No controller? Everything works with mouse and keyboard.

## Level 1 controls

Each flask has its own MIDI Mix strip (flask 1 = strip 1, flask 2 = strip 2 once bought).

| Action | MIDI Mix | Keyboard (flask 1 / flask 2) |
|---|---|---|
| Feed valve (pump once bought) | Fader of the strip | ↑ ↓ / W S |
| Heater output (manual) | Top knob | → ← / D A |
| Temperature setpoint (after thermostat) | Middle knob | |
| Stirrer (after stir plate) | Bottom knob | |
| AUTO / MAN (LED = auto) | Mute | |
| Sell the flask (LED = on spec) | Rec Arm | Space / 2 |
| PID Kp / Ti / Td (after PID) | Strip 4 knobs | |
| Answer Charlie (first / second answer) | Rec Arm 8 / Mute 8 | Space / X |
| Sim speed down / up | Bank ◀ / ▶ | [ / ] |
| Pause (LED = paused) | Solo | P |

**Developer mode** (click the SCALE UP title): strips 5-8 become live balance knobs
(prices, order size, kinetics, heater, feed valve, heat transfer). "Copy numbers" copies the current set.

If your MIDI Mix uses a non-factory preset, click **learn** next to any control and move the hardware knob/fader.

## The physics (Level 1)

Semi-batch, well-mixed reactor with consecutive first-order reactions A → B → C (Arrhenius kinetics).
B → C has a much higher activation energy, so above ~70 °C it starts destroying product.

* Component balances: dnᵢ/dt = F cᵢ,feed + νᵢ r V − F_spill cᵢ
* Energy balance (liquid + glass): (ρ c_p V + C_g) dT/dt = ρ c_p F (T_feed − T) + UA_h φ (T_h − T) − UA_amb (T − T_amb) + Σ(−ΔH_j) r_j V − ṁ_vap ΔH_vap
* Heating mantle has its own heat capacity: C_h dT_h/dt = Q_el − UA_h φ (T_h − T) − UA_air (T_h − T_amb). This lag is why you overshoot.
* φ = wetted fraction of the mantle; an uncovered mantle overheats and trips.
* At 100 °C the surplus heat boils off solvent instead of raising T.
* Scale-up upgrades keep geometry similar, so heat-transfer areas scale with V^(2/3).

Integrated with fixed-step RK4 (h = 0.05 s). `npm test` checks the model against analytic
solutions (consecutive A → B → C, adiabatic temperature rise, Newton cooling, steady-state energy
balance, boiling) and checks that the PID removes offset.

## Code map

* `src/sim/` engine-independent model: ODE solver, thermo data, unit operations, controllers. New equipment = new unit in `src/sim/units/`.
* `src/game/` economy, orders, upgrades (upgrade → physical parameters in `equipment.ts`), alarms.
* `src/midi/` Web MIDI driver for the MIDI Mix (inputs + LEDs + MIDI learn).
* `src/ui/` canvas drawing of the reactor and the trend recorder.
