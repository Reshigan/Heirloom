import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { useAuthStore } from '../stores/authStore';

/**
 * Every public page that is not the home page or the book: one heading, one
 * column, the same header as Sign in. `doc` is the wider column for reading.
 */
export function PublicPage({ title, sub, doc = false, children }: { title: string; sub?: ReactNode; doc?: boolean; children?: ReactNode }) {
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  return (
    <ClothShell noTopbar>
      <div className="fa-page fa-veil fa-auth">
        <nav className="fa-wrap fa-nav" aria-label="Site">
          <HLogo size="md" wordmark href="/" />
          <Link className="fa-link" to={signedIn ? '/ask' : '/login'}>{signedIn ? 'Your people' : 'Sign in'}</Link>
        </nav>
        <div className={doc ? 'fa-auth-col fa-doc' : 'fa-auth-col'}>
          <h1 className="fa-auth-h1">{title}</h1>
          {sub ? <p className="fa-lede">{sub}</p> : null}
          {children}
        </div>
        {doc ? (
          <nav className="fa-wrap fa-foot" aria-label="About Heirloom">
            <Link className="fa-link" to="/privacy">Privacy</Link>
            <Link className="fa-link" to="/terms">Terms</Link>
            <Link className="fa-link" to="/security">Security</Link>
            <Link className="fa-link" to="/contact">Contact</Link>
          </nav>
        ) : null}
      </div>
    </ClothShell>
  );
}

/** A label and its field. The label is always on the screen; nothing is said only in a placeholder. */
export function Field({ id, label, ...input }: { id: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="fa-label" htmlFor={id}>{label}</label>
      <input id={id} className="fa-input" {...input} />
    </div>
  );
}
export const FormError = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className="fa-error" style={{ margin: 0 }}>{children}</p> : null);
