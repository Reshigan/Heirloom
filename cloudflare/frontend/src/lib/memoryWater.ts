/**
 * The water made of someone's answers. Each answer is one current: where it
 * turns and which way comes from its link, its colour belongs to the person who
 * spoke, and it brightens and dims with the loudness of the recording itself.
 * The first question ever asked decides the pattern underneath, so no two
 * members share one, and every new answer changes it without starting again.
 *
 * Worked out on the member's own device. The server holds the shapes locked.
 * Swift and Kotlin carry the same numbers; voiceShape.test.ts pins them.
 */
export const CURRENTS = 8;

/** Sea colours that stay apart from each other and never fight the text. */
export const PERSON_COLOURS: [number, number, number][] = [
  [0.20, 0.66, 0.68], [0.50, 0.40, 0.80], [0.26, 0.68, 0.46],
  [0.78, 0.30, 0.62], [0.90, 0.38, 0.36], [0.30, 0.52, 0.90],
];

export interface Current {
  x: number; y: number; swirl: number; colour: [number, number, number]; levels: number[] | null; start: number;
  /** The answer's link, which names the current. */ token: string;
  /** Not heard yet: it flows in slowly, so its arrival can be watched. */ fresh: boolean;
}
export interface MemoryWater { seed: [number, number]; full: number; currents: Current[] }
export const STILL_WATER: MemoryWater = { seed: [0, 0], full: 0, currents: [] };

/** FNV-1a, 32 bits. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
/** Byte `i` of a hash, 0 to 1. */
const part = (h: number, i: number) => ((h >>> (i * 8)) & 255) / 255;

/** `asks` newest first, each with the name it was sent to. */
/** The voice being played now: its current brightens and turns with it. Set by the player, read by the water. */
export const speaking = { token: '', level: 0 };
/** Water to show in place of the member's own: the front page shows an invented family's. */
export const shown: { water: MemoryWater | null } = { water: null };
/** A person's colour, from their oldest link. */
export const colourOfLink = (token: string) => PERSON_COLOURS[hash32(token) % PERSON_COLOURS.length];

export function memoryWater(asks: { token: string; toName: string; answeredAt: string | null; levels: number[] | null; fresh?: boolean }[]): MemoryWater {
  const answered = asks.filter((a) => a.answeredAt);
  if (!answered.length) return STILL_WATER;
  const first = new Map<string, string>(); // a person's oldest link, which gives them their colour
  for (const a of asks) first.set(a.toName.trim().toLocaleLowerCase(), a.token);
  const s = hash32(asks[asks.length - 1].token);
  return {
    seed: [part(s, 0) * 24 + part(s, 1), part(s, 2) * 24 + part(s, 3)],
    full: 1 - Math.exp(-answered.length / 6),
    // ponytail: the newest eight are drawn one by one; older ones count towards `full`.
    currents: answered.slice(0, CURRENTS).map((a) => {
      const h = hash32(a.token);
      return {
        x: 0.1 + part(h, 0) * 0.8, y: 0.12 + part(h, 1) * 0.76,
        swirl: (part(h, 2) < 0.5 ? -1 : 1) * (0.9 + part(h, 2) * 1.3),
        colour: colourOfLink(first.get(a.toName.trim().toLocaleLowerCase())!),
        levels: a.levels, start: part(h, 3) * 64, token: a.token, fresh: Boolean(a.fresh),
      };
    }),
  };
}

/** How bright a current is now, 0 to 1. A recording passes in 40 seconds, eased so that it breathes and never flickers. */
export function breath(c: Current, seconds: number): number {
  if (!c.levels) return 0.45 + 0.2 * Math.sin(seconds * 0.5 + c.start); // typed: no voice to follow
  const x = c.start + seconds * 1.6;
  let sum = 0;
  for (let i = -2; i <= 2; i++) {
    const y = x + i, n = Math.floor(y), f = y - n;
    sum += (3 - Math.abs(i)) * (c.levels[((n % 64) + 64) % 64] * (1 - f) + c.levels[(n + 1) % 64] * f);
  }
  return sum / 9;
}

/** An invented family's first `n` answers, for the front page. */
export function demoWater(n: number): MemoryWater {
  const names = ['Rose', 'Sam', 'Mei', 'Tom'];
  return memoryWater(Array.from({ length: n }, (_, i) => {
    const k = n - 1 - i; // newest first
    return { token: `demo-${k}`, toName: names[k % names.length], answeredAt: 'x', fresh: true,
      levels: Array.from({ length: 64 }, (_, j) => 0.25 + 0.75 * Math.abs(Math.sin(j * 0.37 + k))) };
  }));
}
