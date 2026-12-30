import { useEffect, useRef } from 'react';
import { RINGS, STILL, ringRadius, toLevels } from '../lib/voiceShape';

/**
 * A voice as ripples (lib/voiceShape.ts). Still when nobody is speaking. While
 * a voice is live or playing, rings leave the centre and open outwards, and
 * the part already heard is lit. Decoration to a screen reader: the words
 * beside it always say what is happening.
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
}

const WARM = [224, 160, 98];
const BONE = [242, 230, 208];
const ink = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

function draw(ctx: CanvasRenderingContext2D, size: number, levels: number[], opt: { flow: number; at: number | null; swell: number; small: boolean }) {
  const { flow, at, swell, small } = opt;
  const mid = size / 2;
  const reach = mid * 0.98;
  const steps = small ? 72 : 180;
  const rings = small ? 5 : RINGS;
  ctx.clearRect(0, 0, size, size);
  ctx.lineJoin = 'round';
  for (let k = 0; k < rings; k++) {
    // Each ring travels one place outwards per turn of `flow`, born and gone faint.
    const ring = ((k + flow) * (RINGS - 1)) / (rings - (flow ? 0 : 1));
    const out = ring / (RINGS - 1);
    if (out > 1) continue;
    const edge = flow ? Math.min(1, out * 5) * Math.min(1, (1 - out) * 4) : 1;
    const base = (0.92 - out * 0.62) * edge;
    const path = (from: number, to: number) => {
      ctx.beginPath();
      for (let i = Math.floor(from * steps); i <= Math.ceil(to * steps); i++) {
        const turn = Math.min(to, Math.max(from, i / steps));
        const a = turn * Math.PI * 2 - Math.PI / 2;
        const r = ringRadius(levels, ring, turn) * reach * (0.94 + swell * 0.06);
        ctx.lineTo(mid + Math.cos(a) * r, mid + Math.sin(a) * r);
      }
      ctx.stroke();
    };
    ctx.lineWidth = (small ? 1 : 1.7 - out * 0.7) * (size / (small ? 84 : 340));
    ctx.strokeStyle = ink(out < 0.34 ? WARM : BONE, at === null ? base : base * 0.42);
    path(0, 1);
    if (at !== null && at > 0) {
      ctx.strokeStyle = ink(WARM, Math.min(1, base * 1.25));
      path(0, Math.min(1, at));
    }
  }
  ctx.beginPath();
  ctx.fillStyle = ink(WARM, 1);
  ctx.arc(mid, mid, size * (small ? 0.035 : 0.018 + swell * 0.012), 0, Math.PI * 2);
  ctx.fill();
}

export function VoiceShape({ levels, progress, live, small = false, drift = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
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
      let shown = levels ?? STILL;
      let loud = 0;
      if (live) {
        const s = live.current;
        shown = (s.length > 5 && toLevels(s)) || STILL;
        loud = Math.min(1, (s[s.length - 1] ?? 0) * 8);
      } else if (at !== null) {
        loud = shown[Math.min(shown.length - 1, Math.floor(at * shown.length))] ?? 0;
      }
      const moving = !still && (Boolean(live) || at !== null || drift) && !held;
      swell += (loud - swell) * Math.min(1, dt / 120);
      // Louder speech sends the ripples out faster, as a heavier drop would.
      flow = moving ? (flow + (dt / 1000) * (drift ? 0.12 : 0.35 + swell * 0.5)) % 1 : held ? flow : 0;
      draw(ctx, el.width, shown, { flow, at, swell: moving ? swell : 0, small });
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
  }, [levels, live, progress, small, drift]);

  return <canvas ref={canvas} className={`qa-shape${small ? ' small' : ''}`} aria-hidden="true" />;
}
