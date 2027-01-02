import { Link } from 'react-router-dom';
import { PublicPage } from '../components/PublicPage';
import { usePageMeta } from '../lib/usePageMeta';

/** Public, signed-out page: Google Play requires a web address that says how to delete an account. */
export function DeleteAccount() {
  usePageMeta('Delete your account', 'How to delete your Heirloom account and everything in it.');
  return (
    <PublicPage doc title="Delete your account">
      <section><h2>On the web</h2><p><Link to="/settings">Sign in and open “You”</Link>. “Delete my account” is at the bottom.</p></section>
      <section><h2>In the iPhone or Android app</h2><p>Sign in, scroll to the bottom of the first screen, and tap “Delete my account”. Enter your password and confirm.</p></section>
      <section><h2>If you cannot sign in</h2><p><Link to="/contact">Write to us</Link> from the email address on the account and ask us to delete it.</p></section>
      <section><h2>What is deleted, and when</h2><p>Your name, email address, questions, the recordings and written answers to them, and replies are deleted at once, and links you sent stop working. Copies leave the last nightly backup within 35 days.</p></section>
    </PublicPage>
  );
}
