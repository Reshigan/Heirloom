/**
 * The voice shape: what a voice does to still water (docs/ASK_LOOP_SPEC.md, "Voice").
 *
 * A recording becomes 64 loudness levels, taken on the device that made it.
 * They bend a set of rings, clockwise from the top: a pause leaves the water
 * calm, a loud word pushes it out. The same levels draw the same shape on the
 * web, on both phones and on paper, so an answer is recognised wherever it
 * appears. It describes one recording. It does not identify a person.
 *
 * Stored as 64 hex digits, sealed like every other field. Swift and Kotlin
 * carry the same geometry; scripts/check-voice-shape.mjs pins the numbers they share.
 */
export const LEVELS = 64;
export const RINGS = 9;

/** Any number of loudness samples, as 64 levels between 0 and 1. Null when there was only silence. */
export function toLevels(samples: number[]): number[] | null {
  const peak = samples.reduce((m, v) => Math.max(m, v), 0);
  if (!samples.length || peak < 0.01) return null;
  const means = Array.from({ length: LEVELS }, (_, i) => {
    const from = Math.floor((i * samples.length) / LEVELS);
    const to = Math.max(from + 1, Math.floor(((i + 1) * samples.length) / LEVELS));
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j];
    // The root lifts quiet speech: loudness is not heard in a straight line.
    return Math.sqrt(sum / (to - from) / peak);
  });
  // A long recording averages flat. Stretching its own range keeps it a shape.
  const low = Math.min(...means);
  const span = Math.max(...means) - low;
  return means.map((v) => (span < 0.05 ? v * 0.5 : (v - low) / span));
}

export const encodeShape = (levels: number[]): string =>
  levels.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 15).toString(16)).join('');

export const decodeShape = (s: string | null | undefined): number[] | null =>
  s && /^[0-9a-f]{64}$/.test(s) ? [...s].map((c) => parseInt(c, 16) / 15) : null;

/**
 * The level at a turn of the circle (0 to 1), with no seam at the top. Catmull-Rom through four
 * neighbours, so there is no corner at each level. brand/mark/make.mjs, VoiceShape.swift and Shape.kt
 * carry this same line; scripts/check-voice-shape.mjs pins the radii they share.
 */
function levelAt(levels: number[], turn: number): number {
  const x = (((turn % 1) + 1) % 1) * LEVELS;
  const i = Math.floor(x);
  const f = x - i;
  const p0 = levels[(i + LEVELS - 1) % LEVELS], p1 = levels[i % LEVELS], p2 = levels[(i + 1) % LEVELS], p3 = levels[(i + 2) % LEVELS];
  return Math.max(0, 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f));
}

/**
 * The radius of one ring at one turn, where 1 is the edge of the drawing.
 * Outer rings bend more and arrive a little later, as a ripple does.
 */
export function ringRadius(levels: number[], ring: number, turn: number): number {
  const out = ring / (RINGS - 1); // 0 innermost, 1 outermost
  const late = turn - (1 - out) * 0.02;
  // Three close readings, so the outline flows and does not spike.
  const l = (levelAt(levels, late - 0.012) + 2 * levelAt(levels, late) + levelAt(levels, late + 0.012)) / 4;
  return 0.2 + out * 0.36 + l * (0.06 + out * 0.38);
}

/** Still water: the shape of someone who has not spoken yet. */
export const STILL: number[] = new Array(LEVELS).fill(0);

const STEPS = 192;
/** One ring as an SVG path in a box from -100 to 100, for print and for still drawings. */
export function ringPath(levels: number[], ring: number): string {
  let d = '';
  for (let i = 0; i < STEPS; i++) {
    const a = (i / STEPS) * Math.PI * 2 - Math.PI / 2;
    const r = ringRadius(levels, ring, i / STEPS) * 100;
    d += `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
  }
  return `${d}Z`;
}

const audioContext = (): AudioContext | null => {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  try { return Ctx ? new Ctx() : null; } catch { return null; }
};

/** Loudness of a stretch of samples between -1 and 1. */
const loudness = (x: Float32Array, from = 0, to = x.length): number => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / Math.max(1, to - from));
};

/** For a recording that came with no shape. Null when this browser cannot decode it. */
export async function levelsOfRecording(bytes: ArrayBuffer): Promise<number[] | null> {
  const ctx = audioContext();
  if (!ctx) return null;
  try {
    const data = (await ctx.decodeAudioData(bytes.slice(0))).getChannelData(0);
    const n = LEVELS * 4;
    return toLevels(Array.from({ length: n }, (_, i) =>
      loudness(data, Math.floor((i * data.length) / n), Math.floor(((i + 1) * data.length) / n))));
  } catch { return null; } finally { void ctx.close().catch(() => {}); }
}

/** Listens to a live microphone. `samples` grows by ten a second until stop(). */
export function listenTo(stream: MediaStream): { samples: number[]; stop: () => void } {
  const samples: number[] = [];
  const ctx = audioContext();
  if (!ctx) return { samples, stop: () => {} };
  void ctx.resume().catch(() => { /* the recording itself does not need this */ });
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => { analyser.getFloatTimeDomainData(buf); samples.push(loudness(buf)); }, 100);
  return { samples, stop: () => { clearInterval(timer); void ctx.close().catch(() => {}); } };
}
