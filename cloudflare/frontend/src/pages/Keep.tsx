import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { hasBackup, openBackup, savedCode, startBackup } from '../lib/askBackup';
import { everything, saveFile } from '../lib/everything';
import { useAsks } from '../lib/asks';
import '../voice/voice.css';

/** Keep — /ask/keep. The recovery code, and one file with everything in it. */
export function Keep() {
  const queryClient = useQueryClient();
  const { data } = useAsks();
  const [code, setCode] = useState(savedCode);
  const [elsewhere, setElsewhere] = useState<boolean | null>(null); // a code was already made on another device
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);

  // The list opens the locked copy and may drop a code that stopped working.
  useEffect(() => { if (data) setCode(savedCode()); }, [data]);
  useEffect(() => { if (!code) hasBackup().then(setElsewhere).catch(() => setNote('This could not be checked. Please look at your connection and open the page again.')); }, [code]);

  const run = async (what: () => Promise<void>) => {
    setBusy(true); setNote(null);
    try { await what(); } catch { setNote('That did not work. Please check your connection and try again.'); } finally { setBusy(false); }
  };
  const make = async (replace = false) => {
    setBusy(true); setNote(null);
    try { await startBackup(replace); } catch {
      setNote(savedCode() ? 'The connection dropped. Write the code down; it will start working the next time you open this page with a signal.'
        : 'That did not work. Please check your connection and try again.');
      if (!savedCode()) hasBackup().then(setElsewhere).catch(() => {});
    } finally { setBusy(false); setLost(false); setCode(savedCode()); }
  };
  const answered = data?.asks.filter((a) => a.answeredAt) ?? [];

  return (
    <ClothShell topbarCenter={<HLogo size={22} />} topbarLeft={<Link to="/ask" className="qa-back">Back</Link>}>
      <Helmet><title>Keep your voices safe — Heirloom</title></Helmet>
      <div className="qa qa-page">
        <h1 className="qa-question">Keep your voices safe</h1>

        <section className="qa-stack" style={{ marginTop: 28 }}>
          {code ? (
            <>
              <h2 className="qa-h2">Your recovery code</h2>
              <p className="qa-code" translate="no">{code}</p>
              <p>Write it down, or save a picture of it, somewhere that is not this phone. On a new phone, sign in and type it here, and every voice comes back.</p>
              <p className="qa-warn">We cannot see this code and cannot find it for you. Anyone who has it and your password can hear everything.</p>
              <button type="button" className="qa-btn" onClick={async () => {
                try { await navigator.clipboard.writeText(code); setNote('Copied.'); } catch { setNote('Copying did not work here. Please write it down.'); }
              }}>Copy the code</button>
            </>
          ) : elsewhere === null ? (note ? null : <ProgressHair />) : elsewhere ? (
            <form className="qa-stack" onSubmit={(e) => { e.preventDefault(); void run(async () => {
              if (!(await openBackup(typed))) { setNote('That code did not open your voices. Check each letter and try again.'); return; }
              setCode(savedCode());
              await queryClient.invalidateQueries({ queryKey: ['asks'] });
              setNote('Your voices are back on this device.');
            }); }}>
              <h2 className="qa-h2">Bring your voices back</h2>
              <p>You made a recovery code on another phone or computer. Type it here.</p>
              <div>
                <label htmlFor="code" className="qa-label">Recovery code</label>
                <input id="code" className="qa-field" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              </div>
              <button type="submit" className="qa-btn primary" disabled={busy || typed.trim().length < 24}>Open my voices</button>
              <p className="qa-quiet">No code? Open the chat where you sent a question and tap your own link. That brings that one back.</p>
              {lost ? (
                <div className="qa-stack">
                  <p>Make a new code? The old one stops working, and the new one covers only what this device can open. Bring back what you can first.</p>
                  <button type="button" className="qa-btn" autoFocus onClick={() => setLost(false)}>Not yet</button>
                  <button type="button" className="qa-btn" disabled={busy} onClick={() => make(true)}>Yes, make a new code</button>
                </div>
              ) : <button type="button" className="qa-btn plain" onClick={() => setLost(true)}>I lost my code</button>}
            </form>
          ) : (
            <>
              <h2 className="qa-h2">Make a recovery code</h2>
              <p>Only your phone can open the answers you were given. If you lose it, this code brings them back. It takes a minute.</p>
              <button type="button" className="qa-btn primary" disabled={busy} onClick={() => make()}>Make my code</button>
            </>
          )}
          {note && <p role="status" className="qa-warn">{note}</p>}
        </section>

        {answered.length > 0 && (
          <section className="qa-section qa-stack">
            <h2 className="qa-h2">One file with everything</h2>
            <p>Every question, answer and recording this device can open, in one file. It opens in any browser, without Heirloom. It is not locked, so mind where you put it.</p>
            <button type="button" className="qa-btn" disabled={busy} onClick={() => run(async () => {
              try {
                saveFile(await everything(answered, (n) => setStep(`${n} of ${answered.length}`)), 'our-voices.html');
              } finally { setStep(null); }
            })}>{step ? `Gathering ${step}` : 'Save the file'}</button>
            {step && <ProgressHair />}
            {data!.locked.length > 0 && <p className="qa-warn">{data!.locked.length} more cannot be opened on this device, so {data!.locked.length === 1 ? 'it is' : 'they are'} not in the file.</p>}
          </section>
        )}
        <p className="qa-quiet">Made memories or letters here before? <Link to="/archive">Open the older archive</Link>. Nothing in it was removed.</p>
      </div>
    </ClothShell>
  );
}
