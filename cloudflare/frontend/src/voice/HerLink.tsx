import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { addToPage, makePage, pagesFor, type HerLink as Page } from '../lib/askPages';
import { day, type MyAsk } from '../lib/asks';
import { ShareAsk } from './ShareAsk';

/**
 * The member's side of her page: make it, send it, or make a new link when the
 * old one got out. Two people can have one name, and a page lets its reader hear
 * everything on it, so the member always sees which questions are going on.
 */
export function HerLink({ name, asks, me }: { name: string; asks: MyAsk[]; me: string }) {
  const queryClient = useQueryClient();
  const [found, setFound] = useState<{ pages: Page[]; loose: MyAsk[] } | null>(null);
  const [failed, setFailed] = useState<'load' | 'save' | null>(null);
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState<string[]>([]); // unticked: for somebody else
  const ids = asks.map((a) => a.id).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => pagesFor(asks).then((f) => { setFound(f); setFailed(null); }, () => setFailed('load')), [ids]);
  useEffect(() => { void load(); }, [load]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setFailed(null);
    try {
      await work();
      setOff([]);
      await load();
      // Saves the page's key with the recovery code as well (lib/asks.ts).
      void queryClient.invalidateQueries({ queryKey: ['asks'] });
    } catch { await load(); setFailed('save'); } finally { setBusy(false); }
  };
  if (!found) {
    return failed ? (
      <section className="qa-section qa-stack">
        <p role="alert" className="qa-warn">The page for <bdi>{name}</bdi> could not be loaded. Please check your connection.</p>
        <button type="button" className="qa-btn" onClick={() => void load()}>Try again</button>
      </section>
    ) : null;
  }
  const { pages, loose } = found;
  const chosen = loose.filter((a) => !off.includes(a.id));
  const openable = pages.filter((p) => p.url);
  return (
    <section className="qa-section qa-stack" aria-busy={busy || undefined}>
      <h2 dir="auto" className="qa-h2">A page for {name} to keep</h2>
      <p>One link that stays the same. Your replies and your next question wait there, and <bdi>{name}</bdi> chooses which answers may be printed in a book.</p>
      {pages.map((p) => <One key={p.id} page={p} name={name} me={me} busy={busy} several={pages.length > 1} asks={asks.filter((a) => p.asks.includes(a.id))}
        onRenew={() => run(() => makePage(name, asks.filter((a) => p.asks.includes(a.id)), p.id))} />)}
      {loose.length > 0 && (
        <>
          {(asks.length > 1 || pages.length > 0) && (
            <fieldset className="qa-stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              <legend style={{ padding: 0, marginBottom: 12 }}>{pages.length ? 'These are not on a page yet.' : 'These go on the page.'} If you know two people called <bdi>{name}</bdi>, untick what was for the other one. Whoever has the link can hear every answer on it.</legend>
              {loose.map((a) => (
                <label key={a.id} className="qa-tick">
                  <input type="checkbox" checked={!off.includes(a.id)} disabled={busy} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== a.id) : [...off, a.id])} />
                  <span><span dir="auto">{a.question}</span><span className="qa-quiet" style={{ display: 'block' }}>Asked {day(a.createdAt)}</span></span>
                </label>
              ))}
            </fieldset>
          )}
          {openable.length === 1 && <button type="button" className="qa-btn" disabled={busy || !chosen.length} onClick={() => void run(() => addToPage(openable[0], chosen))}>Put these on the page above</button>}
          <button type="button" className="qa-btn" disabled={busy || !chosen.length} onClick={() => void run(() => makePage(name, chosen))}>
            {busy ? 'One moment…' : pages.length ? <span>Make a page for another <bdi>{name}</bdi></span> : <span>Make a page for <bdi>{name}</bdi></span>}
          </button>
        </>
      )}
      {failed && <p role="alert" className="qa-warn">That did not work. Please check your connection and try again.</p>}
    </section>
  );
}

function One({ page, name, me, busy, several, asks, onRenew }: { page: Page; name: string; me: string; busy: boolean; several: boolean; asks: MyAsk[]; onRenew: () => void }) {
  const [renew, setRenew] = useState(false);
  return (
    <div className="qa-stack">
      {several && <p dir="auto" className="qa-quiet">The page with “{asks[0]?.question}”</p>}
      {page.url ? (
        <>
          <ShareAsk compact quiet url={page.url} message={`${name}, it’s ${me}. This is your own page. My questions and replies to you will be here, and you can choose what may go in a book. Please keep this message. If you are not sure it is from me, phone me first.`} />
          <p className="qa-quiet">Send it only to <bdi>{name}</bdi>. Whoever has this link can hear everything on the page, and can remove answers.</p>
        </>
      ) : <p><bdi>{name}</bdi> has a page already, made on another phone or browser. Send it from there, or <Link to="/ask/keep" className="qa-back">use your recovery code</Link> to open it here.</p>}
      {renew ? (
        <>
          <p>Make a new link? The page’s old link stops working, so <bdi>{name}</bdi> will need the new one. Someone who already opened an answer from the old page may still be able to play that answer. To stop that, remove the question.</p>
          <button type="button" className="qa-btn" autoFocus disabled={busy} onClick={() => setRenew(false)}>Keep the old link</button>
          <button type="button" className="qa-btn" disabled={busy} onClick={onRenew}>{busy ? 'One moment…' : 'Make a new link'}</button>
        </>
      ) : <button type="button" className="qa-btn plain" onClick={() => setRenew(true)}>{page.url ? 'The link reached someone else' : 'I no longer have that phone'}</button>}
    </div>
  );
}
