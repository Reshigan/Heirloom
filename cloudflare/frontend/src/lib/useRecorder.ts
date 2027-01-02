import { useEffect, useRef, useState } from 'react';
import { listenTo, toLevels } from './voiceShape';

/**
 * Records one voice, for a question, an answer or a reply. Built for a phone
 * in someone's hand: the screen stays on, a call or a lock keeps what was said
 * so far, and the clock follows real time because phones slow timers down.
 */
export type RecordProblem = 'cannot' | 'denied' | 'nomic' | 'failed' | 'empty';
export interface Take { blob: Blob; levels: number[] | null; seconds: number; /** Ended by the phone, not by the person. */ cut: boolean }

export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';

export function useRecorder({ maxSeconds, onTake, onProblem, onPart }: {
  maxSeconds: number; onTake: (t: Take) => void; /** What has been said so far, every five seconds. */ onPart?: (t: Take) => void; onProblem: (p: RecordProblem) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  /** Nothing loud enough to be speech for the last eight seconds. */
  const [quiet, setQuiet] = useState(false);
  const samples = useRef<number[]>([]);
  const recorder = useRef<MediaRecorder | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const wake = useRef<WakeLockSentinel | null>(null);
  const cut = useRef(false);
  const gone = useRef(false);
  const starting = useRef(false);

  const holdScreen = () => {
    navigator.wakeLock?.request('screen').then((w) => { wake.current = w; }).catch(() => { /* not allowed: carry on */ });
  };
  const stopTick = () => { if (tick.current) clearInterval(tick.current); tick.current = null; };
  const stop = (byPhone = false) => {
    if (byPhone) cut.current = true;
    stopTick();
    const rec = recorder.current;
    if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* already stopping */ } }
  };

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stopTick();
      wake.current?.release().catch(() => {});
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // A hidden page (screen lock, a phone call, another app) loses the
  // microphone on most phones. Stop cleanly so the take is kept, not lost.
  useEffect(() => {
    if (!recording) return;
    const seen = () => { if (document.hidden) stop(true); else holdScreen(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [recording]);

  const start = async () => {
    if (starting.current || recording) return;
    if (!canRecord()) { onProblem('cannot'); return; }
    starting.current = true;
    cut.current = false;
    try {
      // One channel: Chrome's AAC encoder fails to start on a two-channel track about one take in ten
      // (EncodingError), which shows as an empty take. A voice needs one channel; a phone that cannot
      // give one ignores the hint.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (gone.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      // AAC in MP4 first: it is the one format every phone and both apps can play.
      const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
        .find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 });
      const ear = listenTo(stream);
      samples.current = ear.samples;
      const chunks: Blob[] = [];
      const began = Date.now();
      const soFar = (): Take => ({
        blob: new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' }), levels: toLevels(ear.samples),
        seconds: Math.max(1, Math.round((Date.now() - began) / 1000)), cut: cut.current,
      });
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
        if (onPart && rec.state === 'recording' && chunks.length % 5 === 0) onPart(soFar());
      };
      rec.onerror = () => stop(true);
      rec.onstop = () => {
        stopTick();
        ear.stop();
        wake.current?.release().catch(() => {});
        wake.current = null;
        stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
        if (gone.current) return;
        setRecording(false);
        const take = soFar();
        if (!take.blob.size) { onProblem('empty'); return; }
        onTake(take);
      };
      // The microphone was taken away (a call, headphones pulled out).
      stream.getAudioTracks().forEach((t) => { t.onended = () => stop(true); });
      recorder.current = rec;
      // A slice each second, so an interruption costs a second and not the take.
      rec.start(1000);
      holdScreen();
      setSeconds(0);
      setQuiet(false);
      setRecording(true);
      tick.current = setInterval(() => {
        const s = Math.floor((Date.now() - began) / 1000);
        setSeconds(Math.min(s, maxSeconds));
        const last = ear.samples.slice(-80);
        setQuiet(last.length === 80 && Math.max(...last) < 0.008);
        if (s >= maxSeconds) stop();
      }, 1000);
    } catch (e) {
      const name = (e as { name?: string }).name;
      if (!gone.current) {
        onProblem(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied'
          : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'nomic' : 'failed');
      }
    } finally {
      starting.current = false;
    }
  };

  return { recording, seconds, quiet, samples, start, stop: () => stop() };
}
