import { useEffect, useRef } from 'react';
import { RINGS, STILL, ringRadius, toLevels } from '../lib/voiceShape';

/**
 * A voice as ripples (lib/voiceShape.ts). Still when nobody is speaking. While
 * a voice is live or playing, rings leave the centre and open outwards, and
 * the part already heard is lit: amber on the dark ground, brown on paper. Rings
 * not yet heard are never amber. A saved voice with no levels is the dot alone:
 * no rings are invented for it. Decoration to a screen reader: the words
 * beside it always say what is happening.
 *
 * The numbers below are shared with VoiceShape.swift and Shape.kt: still rings
 * 0.92 - out * 0.30, unheard rings during playback 0.46, heard rings 1, a moving
 * ring never fainter than 0.46; lines 2 falling to 1.5 CSS px, 1.5 on the small shape.
 */
interface Props {
  levels?: number[] | null;
  /** 0 to 1 while playing. Read each frame, so playback never re-renders React. */
  progress?: () => number | null;
  /** Samples growing from a live microphone. */
  live?: { current: number[] };
  small?: boolean;
  /** Slow ripples with nobody speaking: open water, for the home page only. */
  drift?: boolean;
  /** Still being measured: keep the full box, so nothing under it moves when the rings arrive. */
  pending?: boolean;
}

const WARM = [224, 160, 98];
const BONE = [242, 230, 208];
// On paper (.qa-paper) the rings are ink, and the part already heard is brown.
const INK = [7, 13, 20];
const HEARD = [138, 79, 28];
const ink = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

function draw(ctx: CanvasRenderingContext2D, size: number, levels: number[] | null, opt: { flow: number; at: number | null; swell: number; small: boolean; paper: boolean; px: number }) {
  const { flow, at, swell, small, paper, px } = opt;
  const voice = paper ? HEARD : WARM;
  const mid = size / 2;
  const reach = mid * 0.98;
  const steps = 180; // 64 levels need more than 72 points or the small shape shows facets
  const rings = !levels ? 0 : small ? 5 : RINGS;
  ctx.clearRect(0, 0, size, size);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let k = 0; k < rings; k++) {
    // Each ring travels one place outwards per turn of `flow`, born and gone faint.
    const ring = ((k + flow) * (RINGS - 1)) / (rings - (flow ? 0 : 1));
    const out = ring / (RINGS - 1);
    if (out > 1) continue;
    const edge = flow ? Math.min(1, out * 5) * Math.min(1, (1 - out) * 4) : 1;
    const base = flow ? Math.max(0.46, (0.92 - out * 0.3) * edge) : 0.92 - out * 0.3;
    const path = (from: number, to: number) => {
      // A whole ring is a closed path: no seam at the top. A part of one (the part heard) ends in a round cap.
      const whole = from <= 0 && to >= 1;
      // Joined by curves through the middle of each step, as VoiceShape.swift does, so a crest is round at any size.
      const p: number[][] = [];
      for (let i = Math.floor(from * steps); i <= Math.ceil(to * steps) - (whole ? 1 : 0); i++) {
        const turn = Math.min(to, Math.max(from, i / steps));
        const a = turn * Math.PI * 2 - Math.PI / 2;
        const r = ringRadius(levels!, ring, turn) * reach * (0.94 + swell * 0.06);
        p.push([mid + Math.cos(a) * r, mid + Math.sin(a) * r]);
      }
      const n = p.length;
      const half = (i: number) => [(p[i % n][0] + p[(i + 1) % n][0]) / 2, (p[i % n][1] + p[(i + 1) % n][1]) / 2];
      const curve = (i: number) => ctx.quadraticCurveTo(p[i][0], p[i][1], half(i)[0], half(i)[1]);
      ctx.beginPath();
      if (whole) {
        ctx.moveTo(half(n - 1)[0], half(n - 1)[1]);
        for (let i = 0; i < n; i++) curve(i);
        ctx.closePath();
      } else {
        // Starts where the whole ring starts, so the part heard lies on the ring under it at the top.
        const qa = ((steps - 1) / steps) * Math.PI * 2 - Math.PI / 2;
        const qr = ringRadius(levels!, ring, (steps - 1) / steps) * reach * (0.94 + swell * 0.06);
        ctx.moveTo((mid + Math.cos(qa) * qr + p[0][0]) / 2, (mid + Math.sin(qa) * qr + p[0][1]) / 2);
        curve(0);
        for (let i = 1; i < n - 1; i++) curve(i);
        ctx.lineTo(p[n - 1][0], p[n - 1][1]);
      }
      ctx.stroke();
    };
    ctx.lineWidth = (small ? 1.5 : 2 - out * 0.5) * px;
    ctx.strokeStyle = ink(paper ? INK : BONE, at === null ? base : 0.46);
    path(0, 1);
    if (at !== null && at > 0) {
      ctx.strokeStyle = ink(voice, 1);
      path(0, Math.min(1, at));
    }
  }
  ctx.beginPath();
  ctx.fillStyle = ink(voice, 1);
  // A voice with no levels is the dot alone, 10 CSS px across, as on both phones.
  ctx.arc(mid, mid, !levels && !small ? 5 * px : size * (small ? 0.035 : 0.018 + swell * 0.012), 0, Math.PI * 2);
  ctx.fill();
}

export function VoiceShape({ levels, progress, live, small = false, drift = false, pending = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const paper = Boolean(el.closest('.qa-paper'));
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    let flow = 0;
    let swell = 0;
    let before = 0;
    let lastAt: number | null = null;
    let movedAt = 0;

    const paint = (now: number) => {
      const dt = Math.min(64, now - before);
      before = now;
      const at = progress?.() ?? null;
      if (at !== lastAt) { lastAt = at; movedAt = now; }
      // Paused part way: the ripples hold where they are.
      const held = at !== null && now - movedAt > 300;
      // A saved voice with no levels, or only silence, gets no rings. Live and open water rest as still rings.
      let shown: number[] | null = levels?.some((v) => v > 0) ? levels : live || drift ? STILL : null;
      let loud = 0;
      if (live) {
        const s = live.current;
        shown = (s.length > 5 && toLevels(s)) || STILL;
        loud = Math.min(1, (s[s.length - 1] ?? 0) * 8);
      } else if (at !== null) {
        loud = shown?.[Math.min(shown.length - 1, Math.floor(at * shown.length))] ?? 0;
      }
      const moving = !still && (Boolean(live) || at !== null || drift) && !held;
      swell += (loud - swell) * Math.min(1, dt / 120);
      // Louder speech sends the ripples out faster, as a heavier drop would.
      flow = moving ? (flow + (dt / 1000) * (drift ? 0.12 : 0.35 + swell * 0.5)) % 1 : held ? flow : 0;
      el.classList.toggle('bare', !shown && !pending);
      draw(ctx, el.width, shown, { flow, at, swell: moving ? swell : 0, small, paper, px: el.width / (el.clientWidth || el.width) });
    };
    const size = () => {
      const px = Math.round(el.clientWidth * Math.min(3, window.devicePixelRatio || 1));
      if (px && el.width !== px) { el.width = px; el.height = px; }
      paint(performance.now());
    };
    const watch = new ResizeObserver(size);
    watch.observe(el);
    size();
    if (live || progress || drift) {
      if (still) timer = setInterval(() => paint(performance.now()), 500);
      else { const loop = (t: number) => { paint(t); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); }
    }
    return () => { watch.disconnect(); cancelAnimationFrame(raf); clearInterval(timer); };
  }, [levels, live, progress, small, drift, pending]);

  return <canvas ref={canvas} className={`qa-shape${small ? ' small' : ''}`} aria-hidden="true" />;
}
