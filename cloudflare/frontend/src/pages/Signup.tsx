import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { usePageMeta } from '../lib/usePageMeta';
import { safeRedirect } from '../lib/safeRedirect';
import { billingApi } from '../services/api';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { signupSource } from '../lib/attribution';

/**
 * Signup — one short form for everyone: first name, email, password, terms.
 * Everything else can be given later, from inside. It ends at the question
 * the visitor came to send, or at checkout when they came from a paid plan.
 */

interface SignupErrors { firstName?: string; email?: string; password?: string; acceptedTerms?: string; submit?: string }

/** Stripe's address for the plan picked on /pricing, or null to carry on for free. */
async function checkoutFor(params: URLSearchParams): Promise<string | null> {
  const tier = params.get('tier')?.toUpperCase();
  if (params.get('redirect') || (tier !== 'FAMILY' && tier !== 'DEEP')) return null;
  try {
    // Some regions sell yearly plans only; asking for a monthly one there is refused.
    const pricing: any = await billingApi.getPricing().catch(() => null);
    const annualOnly = (pricing?.data ?? pricing)?.isAnnualOnly;
    const billingCycle = annualOnly || params.get('cycle') === 'annual' ? 'yearly' : 'monthly';
    return (await billingApi.checkout({ tier, billingCycle })).data.url || null;
  } catch { return null; } // never trap a new member at a dead end: billing is in settings
}

export function Signup() {
  usePageMeta('Create your account', 'Create your account, then ask someone you love a question.');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const register = useAuthStore((s) => s.register);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [errors, setErrors] = useState<SignupErrors>({});
  const [isLoading, setIsLoading] = useState(false);
  const paid = !searchParams.get('redirect') && /^(family|deep)$/i.test(searchParams.get('tier') ?? '');

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const e: SignupErrors = {};
    if (!name.trim()) e.firstName = 'Enter your first name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = 'Enter your email address, like name@example.com.';
    if (password.length < 8) e.password = 'Use at least 8 characters.';
    if (!accepted) e.acceptedTerms = 'Tick the box to accept the terms.';
    setErrors(e);
    const first = (['firstName', 'email', 'password', 'acceptedTerms'] as const).find((k) => e[k]);
    if (first) {
      document.getElementById({ firstName: 'ss-name', email: 'ss-email', password: 'ss-pw', acceptedTerms: 'ss-terms' }[first])?.focus();
      return;
    }
    setIsLoading(true);
    try {
      // This form asks for one name. A second word typed into it is used as the last name.
      const [firstName, ...rest] = name.trim().split(/\s+/);
      await register(email.trim(), password, firstName, rest.join(' '), {
        acceptedTerms: true,
        acceptedTermsAt: new Date().toISOString(),
        marketingConsent: false,
        marketingConsentAt: null,
        source: signupSource() ?? searchParams.get('ref') ?? undefined,
      });
      const pay = await checkoutFor(searchParams);
      if (pay) { window.location.href = pay; return; }
      navigate(safeRedirect(searchParams.get('redirect'), '/ask'), { replace: true });
    } catch (err: any) {
      setErrors({ submit: err.response?.data?.error || 'Your account was not created. Check your connection and try again.' });
      setIsLoading(false);
    }
  };

  const keep = new URLSearchParams();
  for (const k of ['redirect', 'q', 'ref']) { const v = searchParams.get(k); if (v) keep.set(k, v); }

  const field = (
    id: string, label: string, key: 'firstName' | 'email' | 'password',
    props: React.InputHTMLAttributes<HTMLInputElement>, hint?: string,
  ) => (
    <div>
      <label className="fa-label" htmlFor={id}>{label}</label>
      <input
        id={id} className="fa-input" required {...props}
        aria-invalid={errors[key] ? 'true' : undefined}
        aria-describedby={errors[key] ? `${id}-err` : hint ? `${id}-hint` : undefined}
      />
      {errors[key]
        ? <p id={`${id}-err`} role="alert" className="fa-error">{errors[key]}</p>
        : hint ? <p id={`${id}-hint`} className="fa-note" style={{ marginTop: 6 }}>{hint}</p> : null}
    </div>
  );

  return (
    <main className="fa-page fa-veil fa-auth">
      <nav className="fa-wrap fa-nav" aria-label="Site">
        <HLogo size="md" wordmark href="/" />
      </nav>
      <div className="fa-auth-col">
        <div>
          <h1 className="fa-auth-h1">Create your account</h1>
          <p className="fa-lede" style={{ marginTop: 10 }}>{paid ? 'Then you can choose how to pay.' : 'Then your question is ready to send.'}</p>
            {!paid && <p className="fa-note">In a chat, an answer can get buried. Here you hear it beside your question, and you can save the recording.</p>}
        </div>
        <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 16 }}>
          {field('ss-name', 'First name', 'firstName', {
            type: 'text', autoComplete: 'given-name', value: name, onChange: (e) => setName(e.target.value),
          })}
          {field('ss-email', 'Email', 'email', {
            type: 'email', autoComplete: 'email', inputMode: 'email', autoCapitalize: 'none',
            value: email, onChange: (e) => setEmail(e.target.value),
          })}
          <div>
            {field('ss-pw', 'Password', 'password', {
              type: showPassword ? 'text' : 'password', autoComplete: 'new-password',
              value: password, onChange: (e) => setPassword(e.target.value),
            }, 'At least 8 characters.')}
            <button type="button" className="fa-link" aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
              {showPassword ? 'Hide password' : 'Show password'}
            </button>
          </div>
          <div>
            <label className="fa-check">
              <input
                id="ss-terms" type="checkbox" required checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
                aria-invalid={errors.acceptedTerms ? 'true' : undefined}
                aria-describedby={errors.acceptedTerms ? 'ss-terms-err' : undefined}
              />
              <span>
                I accept the <Link to="/terms">terms</Link> and the <Link to="/privacy">privacy notice</Link>.
              </span>
            </label>
            {errors.acceptedTerms ? <p id="ss-terms-err" role="alert" className="fa-error">{errors.acceptedTerms}</p> : null}
          </div>
          {errors.submit ? <p role="alert" className="fa-error" style={{ margin: 0 }}>{errors.submit}</p> : null}
          <button type="submit" className="fa-btn" disabled={isLoading}>
            {isLoading ? 'Creating your account…' : 'Create my account'}
          </button>
          {isLoading ? <ProgressHair label="This takes a few seconds." /> : null}
          {paid ? null : <p className="fa-note">Free to start. No card needed.</p>}
        </form>
        <p className="fa-note">
          <Link className="fa-link" to={`/login?${keep}`}>I already have an account</Link>
        </p>
      </div>
    </main>
  );
}
