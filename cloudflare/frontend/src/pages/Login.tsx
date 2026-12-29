import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { usePageMeta } from '../lib/usePageMeta';
import { VaultModal } from '../components/VaultModal';
import { encryptionService } from '../services/encryptionService';
import { ClothShell } from '../loom/components/ClothShell';
import { ProgressHair } from '../loom/components/ProgressHair';
import { HLogo } from '../loom/components/HLogo';
import { safeRedirect } from '../lib/safeRedirect';
import { useOpenWaterBloom } from '../loom/water/useOpenWater';

// Login — a single calm centered column over the global filament backdrop.
export function Login() {
  // open water: visible drift + the memories-bloom, randomized per arrival
  useOpenWaterBloom();
  usePageMeta('Sign in', 'Sign in to Heirloom.');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login } = useAuthStore();
  const redirectUrl = safeRedirect(searchParams.get('redirect'), '/loom/pwa');
  const sessionExpired = searchParams.get('session_expired') === 'true';
  // The way to signup keeps where the visitor was headed (and their question).
  const keep = new URLSearchParams();
  for (const k of ['redirect', 'q', 'ref']) { const v = searchParams.get(k); if (v) keep.set(k, v); }

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [showVaultUnlock, setShowVaultUnlock] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      await login(email, password);
      const encryptionStatus = await encryptionService.getStatus();
      if (encryptionStatus.enabled && !encryptionStatus.unlocked) {
        setShowVaultUnlock(true);
      } else {
        navigate(redirectUrl);
      }
    } catch (err: any) {
      setError(err.response?.data?.error || 'Invalid email or password.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ClothShell noTopbar>
      <main className="fa-page fa-veil fa-auth">
        <nav className="fa-wrap fa-nav" aria-label="Site">
          <HLogo size="md" wordmark href="/" />
        </nav>
        <div className="fa-auth-col">
          <h1 className="fa-auth-h1">Sign in</h1>

          {sessionExpired ? (
            <p role="status" className="fa-note" style={{ color: 'var(--bone)' }}>
              You were signed out. Sign in again to carry on.
            </p>
          ) : null}

          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
            <div>
              <label className="fa-label" htmlFor="l-email">Email</label>
              <input
                id="l-email" type="email" required autoComplete="email" inputMode="email" autoCapitalize="none"
                value={email} onChange={(e) => setEmail(e.target.value)}
                className="fa-input"
              />
            </div>

            <div>
              <label className="fa-label" htmlFor="l-pw">Password</label>
              <input
                id="l-pw" type="password" required autoComplete="current-password"
                value={password} onChange={(e) => setPassword(e.target.value)}
                className="fa-input"
                aria-describedby={error ? 'l-err' : undefined}
              />
              <Link to="/forgot-password" className="fa-link">Forgot your password?</Link>
            </div>

            {error ? <p id="l-err" role="alert" className="fa-error" style={{ margin: 0 }}>{error}</p> : null}

            <button type="submit" className="fa-btn" disabled={isLoading}>
              {isLoading ? 'Signing in…' : 'Sign in'}
            </button>
            {isLoading ? <ProgressHair label="Signing in…" /> : null}
          </form>

          <p className="fa-note">
            <Link className="fa-link" to={`/signup${keep.size ? `?${keep}` : ''}`}>New here? Create an account</Link>
          </p>
        </div>
      </main>

      {showVaultUnlock ? (
        <VaultModal
          isOpen={showVaultUnlock}
          onComplete={() => {
            setShowVaultUnlock(false);
            navigate(redirectUrl);
          }}
        />
      ) : null}
    </ClothShell>
  );
}

