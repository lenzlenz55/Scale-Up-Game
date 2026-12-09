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

| Action | MIDI Mix | Keyboard |
|---|---|---|
| Feed pump P-101 | Fader 1 | ↑ / ↓ |
| Heater output (manual) | Knob 1A (top) | → / ← |
| Temperature setpoint (after thermostat) | Knob 1B | `.` / `,` |
| Stirrer (after stir plate) | Knob 1C | |
| PID Kp / Ti / Td (after PID) | Knobs 2A / 2B / 2C | |
| Heater power on/off (LED = on) | Mute 1 | H |
| AUTO / MAN (LED = auto) | Rec Arm 1 | M |
| Acknowledge alarms (LED blinks on new alarm) | Mute 8 | A |
| Discharge & sell (LED = batch on spec) | Rec Arm 8 | Space |
| Sim speed down / up | Bank ◀ / ▶ | [ / ] |
| Pause (LED = paused) | Solo | P |

If your MIDI Mix uses a non-factory preset, click **learn** next to any control and move the hardware knob/fader.

## The physics (Level 1)

Semi-batch, well-mixed reactor, A → B (desired) and A → C (side), both first order with Arrhenius
kinetics. The side reaction has twice the activation energy, so running hotter is faster but less selective.

* Component balances: dnᵢ/dt = F cᵢ,feed + νᵢ r V − F_spill cᵢ
* Energy balance (liquid + glass): (ρ c_p V + C_g) dT/dt = ρ c_p F (T_feed − T) + UA_h φ (T_h − T) − UA_amb (T − T_amb) + Σ(−ΔH_j) r_j V − ṁ_vap ΔH_vap
* Heating mantle has its own heat capacity: C_h dT_h/dt = Q_el − UA_h φ (T_h − T) − UA_air (T_h − T_amb). This lag is why you overshoot.
* φ = wetted fraction of the mantle; an uncovered mantle overheats and trips.
* At 100 °C the surplus heat boils off solvent instead of raising T.
* Scale-up upgrades keep geometry similar, so heat-transfer areas scale with V^(2/3).

Integrated with fixed-step RK4 (h = 0.05 s). `npm test` checks the model against analytic
solutions (first-order decay, adiabatic temperature rise, Newton cooling, steady-state energy
balance, boiling) and checks that the PID removes offset.

## Code map

* `src/sim/` engine-independent model: ODE solver, thermo data, unit operations, controllers. New equipment = new unit in `src/sim/units/`.
* `src/game/` economy, orders, upgrades (upgrade → physical parameters in `equipment.ts`), alarms.
* `src/midi/` Web MIDI driver for the MIDI Mix (inputs + LEDs + MIDI learn).
* `src/ui/` canvas drawing of the reactor and the trend recorder.
