import { useEffect, useState } from 'react';
import { makePage, pageFor, type HerLink as Link } from '../lib/askPages';
import type { MyAsk } from '../lib/asks';
import { ShareAsk } from './ShareAsk';

/** The member's side of her page: make it, send it, or make a new link when the old one got out. */
export function HerLink({ name, asks, me }: { name: string; asks: MyAsk[]; me: string }) {
  const [page, setPage] = useState<Link | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [renew, setRenew] = useState(false);
  useEffect(() => {
    let live = true;
    pageFor(name).then((p) => { if (live) setPage(p); }, () => { if (live) setPage(null); });
    return () => { live = false; };
  }, [name]);
  const make = async (replaces?: string) => {
    setBusy(true); setFailed(false);
    try { setPage(await makePage(name, asks, replaces)); setRenew(false); } catch { setFailed(true); } finally { setBusy(false); }
  };
  if (page === undefined) return null;
  const answers = asks.some((a) => a.answeredAt);
  return (
    <section className="qa-section qa-stack">
      <h2 dir="auto" className="qa-h2">A page for {name} to keep</h2>
      <p>One link that stays the same. Your replies and your next question wait there{answers ? <>, and <bdi>{name}</bdi> chooses which answers may be printed in a book</> : null}.</p>
      {page ? (
        <>
          <ShareAsk compact quiet url={page.url} message={`${name}, it’s ${me}. This is your own page. My questions and replies to you will be here, and you can choose what may go in a book. Please keep this message. If you are not sure it is from me, phone me first.`} />
          <p className="qa-quiet">Send it only to <bdi>{name}</bdi>. Whoever has this link can hear everything on the page, and can remove answers.</p>
          {renew ? (
            <>
              <p>Make a new link? The one you sent before stops working.</p>
              <button type="button" className="qa-btn" autoFocus disabled={busy} onClick={() => setRenew(false)}>Keep the old link</button>
              <button type="button" className="qa-btn" disabled={busy} onClick={() => void make(page.id)}>{busy ? 'Making it…' : 'Make a new link'}</button>
            </>
          ) : <button type="button" className="qa-btn plain" onClick={() => setRenew(true)}>The link reached someone else</button>}
        </>
      ) : <button type="button" className="qa-btn" disabled={busy} onClick={() => void make()}>{busy ? 'Making it…' : <span>Make a page for <bdi>{name}</bdi></span>}</button>}
      {failed && <p role="alert" className="qa-warn">That did not work. Please check your connection and try again.</p>}
    </section>
  );
}
