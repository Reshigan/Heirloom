/**
 * One file with every question, answer and recording. It opens in any browser,
 * with no internet and no Heirloom, and it is not locked: it is theirs to keep.
 * ponytail: built in memory, so a few hundred long recordings may be too much
 * for an old phone; write it in parts if that is ever reported.
 */
import { askApi } from '../services/api';
import { openBytes, openText } from './askCrypto';
import { day, type MyAsk } from './asks';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const dataUrl = (bytes: ArrayBuffer, type: string) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result as string);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(new Blob([bytes], { type }));
});

/** Throws if any part cannot be fetched: a file missing a voice must not pass for everything. */
export async function everything(asks: MyAsk[], onStep: (done: number) => void): Promise<Blob> {
  const parts: string[] = [];
  const answered = asks.filter((a) => a.answeredAt);
  for (const a of answered) {
    const { data: s } = await askApi.publicGet(a.token);
    const voice = async (which: '' | '/question' | `/reply/${string}`, type: string | null) =>
      `<audio controls preload="none" src="${await dataUrl(await openBytes(a.key, (await askApi.publicAudio(a.token, which)).data), (type || 'audio/mp4').split(';')[0])}"></audio>`;
    const words = async (v: string | null) => (v ? `<p dir="auto">${esc(await openText(a.key, v))}</p>` : '');
    let html = `<section><h2 dir="auto">${esc(a.toName)}: ${esc(a.question)}</h2><p>${esc(day(a.answeredAt!))}${a.justUs ? '. They asked to keep this between you.' : ''}</p>`;
    if (s.hasQuestionAudio) html += `<p>${esc(s.fromName)}, asking:</p>${await voice('/question', s.questionAudioType)}`;
    if (s.hasAudio) html += await voice('', s.audioType);
    html += await words(s.answerText) + await words(s.transcript);
    for (const r of s.replies) {
      try {
        html += `<h3 dir="auto">${esc(await openText(a.key, r.name))}</h3>${r.hasAudio ? await voice(`/reply/${r.id}`, r.audioType) : ''}${await words(r.body)}`;
      } catch (e) {
        // Anyone with the link can add a reply, so a broken or missing one is
        // noted, not fatal. A dropped connection still is.
        const { isAxiosError, response } = e as { isAxiosError?: boolean; response?: { status: number } };
        if (isAxiosError && response?.status !== 404) throw e;
        html += '<p>One reply could not be opened.</p>';
      }
    }
    parts.push(`${html}</section>`);
    onStep(parts.length);
  }
  return new Blob([`<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Our voices</title>
<style>body{font:20px/1.6 Georgia,serif;max-width:40em;margin:2em auto;padding:0 1em}section{border-top:1px solid #999;padding:1em 0}audio{width:100%}p{white-space:pre-wrap}h3{font-size:1em}</style>
<h1>Our voices</h1><p>Saved from Heirloom on ${esc(new Date().toLocaleDateString())}. This file is not locked: anyone who has it can listen.</p>${parts.join('')}</html>`], { type: 'text/html' });
}

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
