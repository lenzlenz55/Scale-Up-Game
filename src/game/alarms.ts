/** ISA-18.2-flavoured alarm handling: active / acknowledged / cleared. */
export type AlarmId = 'TAH' | 'TAHH_HTR' | 'LAH' | 'LAHH' | 'DRY' | 'BOIL';

export interface AlarmDef { id: AlarmId; tag: string; text: string; priority: 1 | 2 | 3 }

export const ALARM_DEFS: Record<AlarmId, AlarmDef> = {
  TAH: { id: 'TAH', tag: 'TI-101 H', text: 'Reactor temperature high (> 90 °C)', priority: 2 },
  BOIL: { id: 'BOIL', tag: 'TI-101 HH', text: 'Reactor boiling: solvent evaporating', priority: 1 },
  TAHH_HTR: { id: 'TAHH_HTR', tag: 'TI-102 HH', text: 'Mantle over-temperature (> 250 °C): heater TRIPPED', priority: 1 },
  LAH: { id: 'LAH', tag: 'LI-101 H', text: 'Level high (> 95 %)', priority: 3 },
  LAHH: { id: 'LAHH', tag: 'LI-101 HH', text: 'Flask overflowing: spilling product', priority: 1 },
  DRY: { id: 'DRY', tag: 'XA-102', text: 'Heater on but mantle not covered by liquid', priority: 3 },
};

interface AlarmState { active: boolean; acked: boolean; since: number }

export class AlarmManager {
  states = new Map<AlarmId, AlarmState>();
  onRaise?: (id: AlarmId) => void;

  set(id: AlarmId, condition: boolean, t: number): void {
    const s = this.states.get(id);
    if (condition) {
      if (!s || !s.active) {
        this.states.set(id, { active: true, acked: false, since: t });
        this.onRaise?.(id);
      }
    } else if (s?.active) {
      s.active = false;
      if (s.acked) this.states.delete(id);
    }
  }

  ackAll(): void {
    for (const [id, s] of this.states) {
      s.acked = true;
      if (!s.active) this.states.delete(id);
    }
  }

  get unacked(): boolean {
    for (const s of this.states.values()) if (!s.acked) return true;
    return false;
  }
  get anyActive(): boolean {
    for (const s of this.states.values()) if (s.active) return true;
    return false;
  }
  list() {
    return [...this.states.entries()]
      .map(([id, s]) => ({ def: ALARM_DEFS[id], ...s }))
      .sort((a, b) => a.def.priority - b.def.priority);
  }
}
