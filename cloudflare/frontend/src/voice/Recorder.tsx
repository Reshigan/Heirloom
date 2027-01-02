import { useEffect, useRef, useState } from 'react';
import { canRecord, useRecorder, type RecordProblem, type Take } from '../lib/useRecorder';
import { VoiceShape } from './VoiceShape';
import { VoicePlayer, clock, type VoiceItem } from './VoicePlayer';
import { en, fill, type Words } from './answerWords';

/** The live half: the ripples of the voice being recorded, the clock, and one button. */
export function Live({ rec, maxSeconds, words = en }: { rec: ReturnType<typeof useRecorder>; maxSeconds: number; words?: Words }) {
  const line = useRef<HTMLParagraphElement>(null);
  const all = useRef<HTMLDivElement>(null);
  // The ripples and the way to stop must both be in view, wherever this opens.
  // A short buzz as it starts and as it stops, for a phone held away from the eyes. No sound.
  useEffect(() => {
    line.current?.focus({ preventScroll: true }); all.current?.scrollIntoView({ block: 'center' });
    navigator.vibrate?.(40);
    return () => { navigator.vibrate?.(40); };
  }, []);
  return (
    <div ref={all} className="qa-stack">
      {/* The word and the clock say it is recording. The ripples are not relied on to. */}
      <p ref={line} tabIndex={-1} className="qa-focus qa-live">
        <span className="qa-mark" aria-hidden="true" />
        <span>{words.recording}</span>
        <span style={{ marginInlineStart: 'auto' }}>{clock(rec.seconds)}</span>
      </p>
      <VoiceShape live={rec.samples} />
      <p className={rec.quiet ? 'qa-warn' : 'qa-quiet'} role={rec.quiet ? 'status' : undefined} style={{ textAlign: 'center' }}>
        {rec.quiet ? words.cannotHear : words.waterMoves}
      </p>
      {rec.seconds >= maxSeconds - 60 && maxSeconds > 60 && <p className="qa-warn" role="status">{words.oneMinute}</p>}
      {/* 24px under the caption: 8 on top of the stack's 16. */}
      <button type="button" className="qa-btn primary qa-stop" style={{ marginTop: 8 }} onClick={rec.stop}>{words.finished}</button>
    </div>
  );
}

const takeIds = new WeakMap<Blob, string>();
let made = 0;
/** A take as something the player can play. */
export function takeItem(take: Take): VoiceItem {
  if (!takeIds.has(take.blob)) takeIds.set(take.blob, `take-${++made}`);
  return { id: takeIds.get(take.blob)!, load: async () => take.blob, levels: take.levels };
}

/**
 * Say it, hear it, keep it or do it again. For a question and for a reply,
 * where nothing is sent until the page around it says so.
 */
export function SayIt({ take, onTake, label, maxSeconds, words = en }: {
  take: Take | null; onTake: (t: Take | null) => void; label: string; maxSeconds: number; words?: Words;
}) {
  const [problem, setProblem] = useState<RecordProblem | null>(null);
  const rec = useRecorder({ maxSeconds, onTake: (t) => { setProblem(null); onTake(t); }, onProblem: setProblem });
  if (rec.recording) return <Live rec={rec} maxSeconds={maxSeconds} words={words} />;
  if (take) {
    return (
      <div className="qa-stack">
        <VoicePlayer items={[takeItem(take)]} total={take.seconds} play={words.listenIt} halt={words.pause}
          opening={words.gettingIt} cannotOpen={words.cannotOpen} cannotPlay={words.cannotPlay} />
        <button type="button" className="qa-btn plain" onClick={() => onTake(null)}>{words.again}</button>
      </div>
    );
  }
  return (
    <div className="qa-stack">
      {problem && <p role="alert" className="qa-warn">{fill(words[problem])}</p>}
      {canRecord() && <button type="button" className="qa-btn" onClick={() => { setProblem(null); void rec.start(); }}>{label}</button>}
    </div>
  );
}
