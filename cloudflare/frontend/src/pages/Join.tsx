import { useEffect, useRef, useState } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { PublicPage } from '../components/PublicPage';
import { ProgressHair } from '../loom/components/ProgressHair';
import { engagementApi } from '../services/api';
import { usePageMeta } from '../lib/usePageMeta';

const PENDING_INVITE_KEY = 'hl-pending-invite';

interface InvitePreview {
  inviterName: string;
  inviteeName: string | null;
  threadName: string | null;
  memberCount: number;
  memoryCount: number;
  sinceYear: number | null;
  sampleTitle: string | null;
}

export function Join() {
  usePageMeta('Your invitation', 'You are invited to a family on Heirloom.');
  const [params] = useSearchParams();
  const code = params.get('code') ?? '';
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [accepting, setAccepting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const navigateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear navigate timer on unmount
  useEffect(() => {
    return () => {
      if (navigateTimer.current) clearTimeout(navigateTimer.current);
    };
  }, []);

  // If already logged in, accept immediately
  useEffect(() => {
    if (!user || !code || done) return;
    setAccepting(true);
    engagementApi.acceptFamilyInvite(code)
      .then(() => { setDone(true); navigateTimer.current = setTimeout(() => navigate('/loom'), 1400); })
      .catch((err) => {
        const msg = err?.response?.data?.error ?? 'The invitation could not be opened.';
        // Already a member or already accepted — still send them home
        if (msg.toLowerCase().includes('already')) {
          navigate('/loom');
        } else {
          setError(msg);
          setAccepting(false);
        }
      });
  }, [user, code, done, navigate]);

  // Store code for post-signup pickup
  const storeAndGo = (to: string) => {
    if (code) localStorage.setItem(PENDING_INVITE_KEY, code);
    navigate(to);
  };

  const isValid = /^INV-[0-9A-F]{8}$/.test(code.toUpperCase());

  // Public preview — proof the thread is real and alive, before sign-up.
  useEffect(() => {
    if (!isValid || !code) return;
    let live = true;
    engagementApi.invitePreview(code)
      .then((r) => { if (live) setPreview(r.data); })
      .catch(() => { /* preview is a nicety — silent on failure */ });
    return () => { live = false; };
  }, [isValid, code]);

  if (!isValid) {
    return (
      <PublicPage title="This invitation does not work" sub="It may have expired, or part of the link is missing. Please ask the person who sent it for a new one.">
        <Link className="fa-link" to="/">Go to the start</Link>
      </PublicPage>
    );
  }
  if (accepting && !done) {
    return <PublicPage title="Opening your invitation"><div role="status"><ProgressHair label="Opening your invitation" /></div></PublicPage>;
  }
  if (done) return <PublicPage title="You have joined your family" sub="Taking you there now."><span role="status" /></PublicPage>;
  if (error) {
    return (
      <PublicPage title="That did not work" sub={error}>
        <Link className="fa-link" to="/loom">Go to Heirloom</Link>
      </PublicPage>
    );
  }
  const facts = preview ? [
    preview.sinceYear ? `Kept since ${preview.sinceYear}.` : null,
    preview.memberCount > 1 ? `${preview.memberCount} people are in it.` : null,
  ].filter(Boolean).join(' ') : '';
  return (
    <PublicPage
      title={preview ? `${preview.inviterName} has invited you` : 'Your family has invited you'}
      sub={<>{preview?.threadName ? <><bdi>{preview.threadName}</bdi> is a place </> : 'It is a place '}where your family keeps its memories, letters and stories. Add your own, or only read what is there.</>}
    >
      {preview?.sampleTitle ? <p style={{ margin: 0 }}>Something already in it: <bdi>“{preview.sampleTitle}”</bdi></p> : null}
      {facts ? <p className="fa-note">{facts}</p> : null}
      <button type="button" className="fa-btn" onClick={() => storeAndGo('/signup')}>Create an account</button>
      <button type="button" className="fa-link" onClick={() => storeAndGo('/login')}>I have an account already</button>
      <p className="fa-note">Your invitation code: {code.toUpperCase()}</p>
    </PublicPage>
  );
}
