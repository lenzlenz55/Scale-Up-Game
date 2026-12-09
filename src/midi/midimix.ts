/**
 * Akai MIDI Mix over Web MIDI. Factory mapping (MIDI channel 1):
 *  Knobs (rows A/B/C) per strip: 16-18, 20-22, 24-26, 28-30, 46-48, 50-52, 54-56, 58-60
 *  Faders: 19, 23, 27, 31, 49, 53, 57, 61; Master: 62
 *  Mute notes 1,4,...,22; Rec Arm notes 3,6,...,24; Bank L 25, Bank R 26, Solo 27
 * LEDs on Mute/Rec Arm/Bank are lit by sending note-on with the same note.
 * Any control can be re-bound with MIDI learn (stored in localStorage).
 */
export type ControlKind = 'cc' | 'note';
export interface Binding { kind: ControlKind; num: number }

const KNOB_BASE = [16, 20, 24, 28, 46, 50, 54, 58];
export const MIX = {
  knob: (strip: number, row: 0 | 1 | 2): Binding => ({ kind: 'cc', num: KNOB_BASE[strip - 1] + row }),
  fader: (strip: number): Binding => ({ kind: 'cc', num: KNOB_BASE[strip - 1] + 3 }),
  master: { kind: 'cc', num: 62 } as Binding,
  mute: (strip: number): Binding => ({ kind: 'note', num: (strip - 1) * 3 + 1 }),
  recArm: (strip: number): Binding => ({ kind: 'note', num: (strip - 1) * 3 + 3 }),
  bankLeft: { kind: 'note', num: 25 } as Binding,
  bankRight: { kind: 'note', num: 26 } as Binding,
  solo: { kind: 'note', num: 27 } as Binding,
};

export const bindKey = (b: Binding) => `${b.kind}:${b.num}`;

type CCHandler = (value01: number) => void;
type NoteHandler = () => void;

export class MidiMix {
  access: MIDIAccess | null = null;
  status = 'Web MIDI not started';
  connected = false;
  lastMessage = '';
  private ccHandlers = new Map<string, CCHandler>();
  private noteHandlers = new Map<string, NoteHandler>();
  private outputs: MIDIOutput[] = [];
  private ledCache = new Map<number, boolean>();
  learnCallback: ((b: Binding) => void) | null = null;
  onChange?: () => void;

  async start(): Promise<void> {
    if (!('requestMIDIAccess' in navigator)) {
      this.status = 'This browser has no Web MIDI (use Chrome or Edge). Keyboard/mouse still work.';
      this.onChange?.();
      return;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this.scan();
      this.scan();
    } catch (e) {
      this.status = 'MIDI permission denied. Keyboard/mouse still work.';
      this.onChange?.();
    }
  }

  private scan(): void {
    if (!this.access) return;
    const inputs = [...this.access.inputs.values()];
    for (const inp of inputs) inp.onmidimessage = (ev) => this.handle(ev);
    this.outputs = [...this.access.outputs.values()].filter((o) => /mix/i.test(o.name ?? ''));
    const mix = inputs.find((i) => /mix/i.test(i.name ?? ''));
    this.connected = !!mix;
    this.status = mix
      ? `Connected: ${mix.name}`
      : inputs.length
        ? `MIDI inputs found (${inputs.map((i) => i.name).join(', ')}) but no MIDI Mix`
        : 'No MIDI device. Plug in the MIDI Mix (keyboard/mouse work meanwhile).';
    this.ledCache.clear();
    this.onChange?.();
  }

  private handle(ev: MIDIMessageEvent): void {
    const d = ev.data;
    if (!d || d.length < 3) return;
    const type = d[0] & 0xf0;
    const num = d[1];
    const val = d[2];
    if (type === 0xb0) {
      this.lastMessage = `CC ${num} = ${val}`;
      const b: Binding = { kind: 'cc', num };
      if (this.learnCallback) { this.learnCallback(b); this.learnCallback = null; return; }
      this.ccHandlers.get(bindKey(b))?.(val / 127);
    } else if (type === 0x90 && val > 0) {
      this.lastMessage = `Note ${num} on`;
      const b: Binding = { kind: 'note', num };
      if (this.learnCallback) { this.learnCallback(b); this.learnCallback = null; return; }
      this.noteHandlers.get(bindKey(b))?.();
    }
    this.onChange?.();
  }

  onCC(b: Binding, h: CCHandler) { this.ccHandlers.set(bindKey(b), h); }
  onNote(b: Binding, h: NoteHandler) { this.noteHandlers.set(bindKey(b), h); }
  clearHandlers() { this.ccHandlers.clear(); this.noteHandlers.clear(); }

  /** Set a button LED; only sends on change to keep the bus quiet. */
  led(b: Binding, on: boolean): void {
    if (b.kind !== 'note') return;
    if (this.ledCache.get(b.num) === on) return;
    this.ledCache.set(b.num, on);
    for (const o of this.outputs) o.send([0x90, b.num, on ? 127 : 0]);
  }

  allLedsOff(): void {
    for (let n = 1; n <= 27; n++) for (const o of this.outputs) o.send([0x90, n, 0]);
    this.ledCache.clear();
  }
}
