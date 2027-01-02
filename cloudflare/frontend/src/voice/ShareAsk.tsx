import { useEffect, useState } from 'react';
import { askStep } from '../lib/attribution';
import { enableWebPush, notificationPermission, webPushEnabled } from '../lib/webPush';

/**
 * Sends the link by whatever this family already uses. The words can be
 * changed first: a message that sounds like you is the best proof it is not a
 * trick.
 */
export function askMessage(a: { toName: string; question: string; from: string; spoken: boolean; child?: string | null }): string {
  return `${a.toName}, it’s ${a.from}. ${a.child ? `${a.child} has a question for you:` : 'May I ask you something?'} “${a.question}” ${!a.spoken ? '' : a.child ? `You can hear ${a.child} ask it. ` : 'I recorded myself asking it. '}`
    + 'You can answer by voice from this link, whenever it suits you. If you are not sure this is from me, phone me first.';
}

export function ShareAsk({ message, url, compact = false, quiet = false }: { message: string; url: string; compact?: boolean; /** Another button on the screen is the filled one. */ quiet?: boolean }) {
  const [text, setText] = useState(message);
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState(false);
  useEffect(() => setText(message), [message]);
  const id = url.slice(-8);
  const canShare = typeof navigator.share === 'function';
  // The link is /q/<token>#key; only the token is named, never the key.
  const sent = () => askStep(url.split('#')[0].split('/').pop() ?? '', 'shared');

  const copy = async () => {
    try { await navigator.clipboard.writeText(`${text} ${url}`); sent(); setCopied(true); setTimeout(() => setCopied(false), 4000); }
    catch { setByHand(true); } // clipboard refused: show the link to copy by hand
  };
  return (
    <div className="qa-stack">
      {!compact && (
        <div>
          <label htmlFor={`msg-${id}`} className="qa-label">The message. Change it so it sounds like you.</label>
          <textarea id={`msg-${id}`} dir="auto" className="qa-field" rows={6} style={{ resize: 'vertical' }} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      )}
      {canShare && <button type="button" className={`qa-btn${quiet ? '' : ' primary'}`} onClick={() => navigator.share({ text, url }).then(sent, () => { /* cancelled */ })}>Send the link</button>}
      {/* The app scheme, never wa.me: a web address would carry the link's key
          to WhatsApp's server whenever the app is not installed. Phones only. */}
      {!canShare && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && (
        <a className="qa-btn" onClick={sent} href={`whatsapp://send?text=${encodeURIComponent(`${text} ${url}`)}`}>Send on WhatsApp</a>
      )}
      <button type="button" className={`qa-btn${canShare || quiet ? '' : ' primary'}`} onClick={copy}>{copied ? 'Copied. Paste it into a message.' : 'Copy the message and link'}</button>
      {byHand && (
        <div role="status">
          <label htmlFor={`link-${id}`} className="qa-label">Copying did not work here. Select the link below and copy it yourself.</label>
          <input id={`link-${id}`} className="qa-field" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
    </div>
  );
}

/** Offers a browser notice, where the browser can give one. Mail is sent either way. */
export function TellMe({ name }: { name: string }) {
  const [state, setState] = useState<'offer' | 'busy' | 'on' | 'no'>(
    () => (notificationPermission() === 'denied' ? 'no' : 'offer'));
  if (!webPushEnabled() || state === 'no') return null;
  if (state === 'on') return <p role="status" className="qa-quiet">This device will tell you when {name} answers.</p>;
  return (
    <button type="button" className="qa-btn plain" disabled={state === 'busy'} onClick={async () => {
      setState('busy');
      setState((await enableWebPush().catch(() => false)) ? 'on' : 'no');
    }}>Notify me when {name} answers</button>
  );
}
