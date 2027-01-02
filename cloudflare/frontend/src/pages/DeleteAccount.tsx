import { Link } from 'react-router-dom';
import { ClothShell } from '../loom/components/ClothShell';
import { usePageMeta } from '../lib/usePageMeta';

const heading = { fontFamily: 'var(--serif-display)', fontWeight: 500, color: 'var(--bone)', lineHeight: 1.2 } as const;
const prose = { fontFamily: 'var(--serif)', fontSize: 18, lineHeight: 1.7, color: 'var(--bone-dim)', marginTop: 12 } as const;

/** Public, signed-out page: Google Play requires a web address that says how to delete an account. */
export function DeleteAccount() {
  usePageMeta('Delete your account', 'How to delete your Heirloom account and everything in it.');
  return (
    <ClothShell topbarCenter="Delete account">
      <main style={{ maxWidth: '62ch', margin: '0 auto', padding: 'var(--page-pad-top) var(--page-pad-x) var(--page-clear)' }}>
        <h1 style={{ ...heading, fontSize: 'clamp(32px, 5vw, 44px)', margin: 0 }}>Delete your Heirloom account</h1>
        <h2 style={{ ...heading, fontSize: 26, marginTop: 44 }}>In the iPhone or Android app</h2>
        <p style={prose}>
          Sign in, scroll to the bottom of the first screen, and tap “Delete my account”. Enter your password and confirm.
        </p>
        <h2 style={{ ...heading, fontSize: 26, marginTop: 44 }}>On the web</h2>
        <p style={prose}>
          <Link to="/settings" style={{ color: 'var(--bone)', textDecoration: 'underline' }}>Sign in and open settings</Link>, then
          choose to delete your account.
        </p>
        <h2 style={{ ...heading, fontSize: 26, marginTop: 44 }}>If you cannot sign in</h2>
        <p style={prose}>
          <Link to="/contact" style={{ color: 'var(--bone)', textDecoration: 'underline' }}>Write to us</Link> from the email address on the account and ask us to delete it.
        </p>
        <h2 style={{ ...heading, fontSize: 26, marginTop: 44 }}>What is deleted, and when</h2>
        <p style={prose}>
          Your name, email address, questions, the recordings and written answers to them, and replies are deleted at once, and
          links you sent stop working. Copies leave the last nightly backup within 35 days.
        </p>
      </main>
    </ClothShell>
  );
}
