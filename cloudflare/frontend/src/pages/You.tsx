import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { useDisplayPreferences, type TextScale } from '../loom/useDisplayPreferences';
import { billingApi, settingsApi } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { usePageMeta } from '../lib/usePageMeta';
import { savedCode } from '../lib/askBackup';
import '../voice/voice.css';

/**
 * You: the member's own account, at /settings. Only what the product of today has: who they are, how they
 * sign in, how large the words are, their recovery code, and the way out. The older archive keeps its own
 * settings page (Settings.tsx), which App.tsx shows instead once /archive has been opened.
 */
const SIZES: [TextScale, string][] = [[100, 'Normal'], [120, 'Large'], [140, 'Larger'], [160, 'Largest']];
const why = (e: unknown, otherwise: string) => (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? otherwise;

export function You() {
  usePageMeta('You');
  const { user, updateUser, logout } = useAuthStore();
  const navigate = useNavigate();
  const { textScale, setTextScale, highContrast, setHighContrast } = useDisplayPreferences();
  // A plan is no longer sold. Somebody who still pays for one must always be able to find it and stop it.
  const { data: plan } = useQuery({ queryKey: ['subscription'], queryFn: () => billingApi.getSubscription().then((r) => r.data), retry: false });
  const pays = Boolean(plan && plan.status !== 'TRIALING' && plan.tier && !['STARTER', 'FREE'].includes(plan.tier));
  const leave = async () => { await logout(); navigate('/', { replace: true }); };

  return (
    <ClothShell sleeve="white" topbarLeft={<HLogo size={22} />}>
      <div className="qa qa-page you">
        <h1 className="qa-question">You</h1>

        <section className="qa-section qa-stack">
          <h2 className="qa-h2">Your voices</h2>
          <p>{savedCode() ? 'You have a recovery code. It brings every voice back if this phone is lost.' : 'If this phone is lost, the voices on it are lost too, unless you have a recovery code.'}</p>
          <Link to="/ask/keep" className="qa-btn">{savedCode() ? 'See my recovery code' : 'Make a recovery code'}</Link>
        </section>

        <section className="qa-section qa-stack">
          <h2 className="qa-h2">Your account</h2>
          <Change title="Your name" now={[user?.firstName, user?.lastName].filter(Boolean).join(' ')} fields={[
            { id: 'first', label: 'First name', autoComplete: 'given-name', initial: user?.firstName ?? '' },
            { id: 'last', label: 'Last name', autoComplete: 'family-name', initial: user?.lastName ?? '' },
          ]} save={async (v) => { await settingsApi.updateProfile({ firstName: v.first.trim(), lastName: v.last.trim() }); updateUser({ firstName: v.first.trim(), lastName: v.last.trim() }); }}
            done="Saved." note="Your first name is in every message you send." />
          <Change title="Email address" now={user?.email ?? ''} fields={[
            { id: 'email', label: 'New email address', type: 'email', autoComplete: 'email' },
            { id: 'email-pw', label: 'Your password', type: 'password', autoComplete: 'current-password' },
          ]} save={async (v) => { await settingsApi.changeEmail({ newEmail: v.email.trim(), password: v['email-pw'] }); }}
            done="Done. Use the new address the next time you sign in." />
          <Change title="Password" fields={[
            { id: 'pw-now', label: 'The password you have now', type: 'password', autoComplete: 'current-password' },
            { id: 'pw-new', label: 'New password, at least 8 characters', type: 'password', autoComplete: 'new-password', minLength: 8 },
          ]} save={async (v) => { await settingsApi.changePassword({ currentPassword: v['pw-now'], newPassword: v['pw-new'] }); }}
            done="Your password is changed." />
          {pays && <Link to="/billing" className="qa-btn">See or stop your plan</Link>}
        </section>

        <section className="qa-section qa-stack">
          <h2 className="qa-h2" id="size">Reading</h2>
          <div className="qa-choices" role="group" aria-label="Size of the words">
            {SIZES.map(([n, l]) => <button key={n} type="button" className="qa-choice" aria-pressed={textScale === n} onClick={() => setTextScale(n)}>{l}</button>)}
          </div>
          <label className="qa-tick"><input type="checkbox" checked={highContrast} onChange={(e) => setHighContrast(e.target.checked)} /><span>Stronger contrast: black words on white</span></label>
        </section>

        <section className="qa-section qa-stack">
          <h2 className="qa-h2">Help</h2>
          <div className="you-links">
          <Link to="/contact" className="qa-btn plain">Write to us</Link>
          <Link to="/book-of-answers" className="qa-btn plain">How the book works</Link>
          <Link to="/privacy" className="qa-btn plain">Privacy</Link>
          <Link to="/terms" className="qa-btn plain">Terms</Link>
          <Link to="/archive" className="qa-btn plain">Open the older archive, if you made memories or letters here before</Link>
          </div>
        </section>

        <section className="qa-section qa-stack">
          <button type="button" className="qa-btn" onClick={() => void leave()}>Sign out</button>
          <Change title="Delete my account" danger fields={[{ id: 'del', label: 'Your password', type: 'password', autoComplete: 'current-password' }]}
            note="Everything goes, for everyone: your questions, every recording and answer, your replies, and the links you sent. It cannot be undone, and a recovery code will not bring it back. Save one file with everything first, if you want to keep the voices."
            extra={<Link to="/ask/keep" className="qa-btn">Save everything first</Link>}
            save={async (v) => { await settingsApi.deleteAccount(v.del); await leave(); }} act="Yes, delete it all for good" />
        </section>
      </div>
    </ClothShell>
  );
}

interface FieldOf { id: string; label: string; type?: string; autoComplete: string; minLength?: number; initial?: string }

/** One thing that can be changed: what it is now, and its form once asked for. */
function Change({ title, now, fields, save, done, note, extra, act = 'Save', danger }: {
  title: string; now?: string; fields: FieldOf[]; save: (v: Record<string, string>) => Promise<void>; done?: string; note?: string; extra?: ReactNode; act?: string; danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true); setError(null);
    try { await save(v); setOpen(false); setSaid(done ?? null); }
    catch (err) { setError(why(err, 'That did not work. Please check your connection and try again.')); }
    finally { setBusy(false); }
  };
  if (!open) {
    return danger ? <button type="button" className="qa-btn plain" onClick={() => setOpen(true)}>{title}</button> : (
      <div className="you-row">
        <div><b>{title}</b>{now && <span dir="auto">{now}</span>}{said && <span role="status">{said}</span>}</div>
        <button type="button" className="qa-btn plain" aria-label={`Change: ${title}`} onClick={() => { setOpen(true); setSaid(null); }}>Change</button>
      </div>
    );
  }
  return (
    <form className="qa-stack you-form" onSubmit={send}>
      <h3>{title}</h3>
      {note && <p className={danger ? undefined : 'qa-quiet'}>{note}</p>}
      {extra}
      {fields.map(({ id, label, initial, ...input }, i) => (
        <div key={id}>
          <label className="qa-label" htmlFor={id}>{label}</label>
          <input id={id} name={id} className="qa-field" defaultValue={initial} required autoFocus={i === 0 && !danger} maxLength={200} {...input} />
        </div>
      ))}
      {error && <p role="alert" className="qa-warn">{error}</p>}
      <button type="submit" className={`qa-btn${danger ? '' : ' primary'}`} disabled={busy}>{busy ? 'One moment…' : act}</button>
      <button type="button" className="qa-btn plain" onClick={() => { setOpen(false); setError(null); }}>{danger ? 'Keep my account' : 'Never mind'}</button>
    </form>
  );
}
