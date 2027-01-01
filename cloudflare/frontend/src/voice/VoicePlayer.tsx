import { askStep } from '../lib/attribution';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProgressHair } from '../loom/components/ProgressHair';
import { levelsOfRecording } from '../lib/voiceShape';
import { speaking } from '../lib/memoryWater';
import { VoiceShape } from './VoiceShape';

/**
 * One voice, or several in a row, with one large button. Nothing ever plays by
 * itself: the first sound always follows a tap.
 */
export interface VoiceItem {
  id: string;
  /** The opened recording. Called once, just before it is needed. */
  load: () => Promise<Blob>;
  levels: number[] | null;
  /** The answer's link, when this voice is an answer: its current in the water moves with it. */
  water?: string;
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

interface Props {
  items: VoiceItem[];
  play: string; halt: string;
  /** Length in seconds when known: a fresh recording often reports none. */
  total?: number;
  primary?: boolean; small?: boolean;
  /** While what it plays is being sent: the button is off, and a voice that was playing stops. */
  disabled?: boolean;
  cannotOpen: string; cannotPlay: string; opening: string;
  /** Offers the recording as a file, named so, in the format it really is. */
  save?: { name: string; label: string };
  /** `onEnded`: the voice finished. `onStuck`: it cannot be fetched or played. Nobody is ever left waiting. */
  onStuck?: () => void; /** Stopped part way: not the same as heard. */ onPaused?: () => void; onStart?: () => void; onEnded?: () => void; onItem?: (index: number) => void;
}

export function VoicePlayer({ items, play, halt, total, primary, small, disabled, cannotOpen, cannotPlay, opening, save, onStuck, onPaused, onStart, onEnded, onItem }: Props) {
  const audio = useRef<HTMLAudioElement>(null);
  const [index, setIndex] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [type, setType] = useState('');
  const [found, setFound] = useState<Record<string, number[] | null>>({});
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(total ?? 0);
  const [failed, setFailed] = useState<'open' | 'play' | null>(null);
  const goOn = useRef(false);
  const item = items[index];
  const id = item?.id;

  const cannot = () => { setFailed('play'); onStuck?.(); };

  // Fetched ahead of the tap: some phones refuse to play if the tap has to wait.
  useEffect(() => {
    if (!item) return;
    let made: string | null = null;
    let gone = false;
    setUrl(null); setAt(0); setFailed(null); setLength(total ?? 0);
    item.load().then(async (blob) => {
      if (gone) return;
      made = URL.createObjectURL(blob);
      setType(blob.type);
      setUrl(made);
      if (!item.levels) {
        const levels = await levelsOfRecording(await blob.arrayBuffer());
        if (!gone) setFound((f) => ({ ...f, [item.id]: levels }));
      }
    }).catch(() => {
      if (gone) return;
      setFailed('open');
      onStuck?.(); // nothing to wait for: let the rest of the page through
    });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (url && goOn.current) { goOn.current = false; audio.current?.play().catch(cannot); }
  }, [url]);

  // One voice at a time: starting this one stops any other on the page.
  useEffect(() => {
    const hush = (e: Event) => { if ((e as CustomEvent).detail !== audio.current) audio.current?.pause(); };
    window.addEventListener('voice:start', hush);
    return () => window.removeEventListener('voice:start', hush);
  }, []);

  const progress = useCallback(() => {
    const a = audio.current;
    if (!a || (a.paused && a.currentTime === 0)) return null;
    const whole = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : length;
    return whole ? Math.min(1, a.currentTime / whole) : 0;
  }, [length]);

  // The water listens too: this answer's current brightens with the voice.
  useEffect(() => {
    if (!playing || !item?.water) return;
    askStep(item.water, 'heard');
    const levels = item.levels ?? found[item.id];
    const tick = setInterval(() => {
      speaking.token = item.water!;
      speaking.level = levels ? levels[Math.min(63, Math.floor((progress() ?? 0) * 64))] : 0.6;
    }, 80);
    return () => { clearInterval(tick); speaking.level = 0; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, id, found]);

  useEffect(() => { if (disabled) audio.current?.pause(); }, [disabled]);

  const ended = () => {
    setPlaying(false); setAt(0);
    if (index + 1 < items.length) { goOn.current = true; setIndex(index + 1); onItem?.(index + 1); return; }
    if (items.length > 1) { setIndex(0); onItem?.(0); }
    onEnded?.();
  };
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (playing) { a.pause(); onPaused?.(); return; }
    window.dispatchEvent(new CustomEvent('voice:start', { detail: a }));
    onStart?.();
    a.play().catch(cannot);
  };

  if (!item) return null;
  const levels = item.levels ?? found[item.id] ?? null;
  return (
    <div className={small ? undefined : 'qa-stack'}>
      {!small && <VoiceShape levels={levels} progress={progress} pending={!item.levels && found[item.id] === undefined && !failed} />}
      <audio
        ref={audio} src={url ?? undefined} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration); }}
        onEnded={ended} onError={() => { if (url) cannot(); }}
      />
      <div style={small ? { display: 'flex', alignItems: 'center', gap: 16 } : undefined}>
        {small && <VoiceShape levels={levels} progress={progress} small />}
        <div style={{ flex: 1 }}>
          {!url && !failed ? (
            <div><ProgressHair /><p className="qa-quiet" style={{ marginTop: 12 }}>{opening}</p></div>
          ) : failed === 'open' ? (
            <p role="alert" className="qa-warn">{cannotOpen}</p>
          ) : (
            <>
              <button type="button" className={`qa-btn${primary ? ' primary' : ''}`} disabled={disabled} onClick={toggle}>{playing ? halt : play}</button>
              {failed ? <p role="alert" className="qa-warn" style={{ marginTop: 10 }}>{cannotPlay}</p>
                : <p className="qa-time" style={{ marginTop: 10 }}>{clock(at)}{length >= 1 ? ` / ${clock(length)}` : ''}</p>}
              {save && url && <a className="qa-btn plain" href={url} download={`${save.name.replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 60) || 'voice'}.${/mp4|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm'}`}>{save.label}</a>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
