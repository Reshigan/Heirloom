import { Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';

/**
 * BottomNav — the one bar at the foot of the signed-in app.
 *
 * People and voices are the product, so they come first, and the middle
 * is the one way to add: ask someone a question. Older rooms (the Deep,
 * family tree, archive) are reached from "You"; nothing in them was removed.
 *
 * Plain words, no icons (§2.6). Only for signed-in members, and never on the
 * public site, the auth screens or admin.
 */
const NAV = [
  { label: 'People',  href: '/ask' },
  { label: 'Letters', href: '/letters' },
  { label: 'Ask',     href: '/ask/new' },
  { label: 'Book',    href: '/ask/book' },
  { label: 'You',     href: '/loom/profile' },
] as const;

// Public / chrome-free surfaces where the persistent nav must not appear.
const HIDE_EXACT = new Set(['/']);
const HIDE_PREFIXES = ['/login', '/signup', '/pricing', '/privacy', '/terms', '/admin', '/onboarding', '/loom/marketing', '/q'];

/** The shell reserves this much bottom space so content clears the nav. */
// 76px bar + 20px so content clears the capture tile that rises 16px above it.
export const BOTTOM_NAV_CLEARANCE = 'calc(96px + env(safe-area-inset-bottom, 0px))';

export function BottomNav() {
  const { pathname } = useLocation();
  const { isAuthenticated } = useAuthStore();

  const hidden =
    !isAuthenticated ||
    HIDE_EXACT.has(pathname) ||
    HIDE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
  if (hidden) return null;

  return (
    <nav
      aria-label="Main"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        height: 'calc(76px + env(safe-area-inset-bottom, 0px))',
        zIndex: 30,
        // Solid ink (not translucent) so scrolling content never bleeds through
        // the bar and reads as a collision — and no glass/blur, per §2.6.
        background: 'var(--ink)',
        backdropFilter: 'none',
        borderTop: '1px solid var(--rule)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Centered group: on a phone this fills the bar; on web the four
          destinations hold together as one centered composition instead of
          stretching edge-to-edge. */}
      <div style={{
        maxWidth: 560,
        width: '100%',
        height: '100%',
        margin: '0 auto',
        padding: '0 10px',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'stretch',
      }}>
      {NAV.map((item) => {
        const isActive = pathname === item.href || (item.href === '/ask' && pathname.startsWith('/ask/voices'));

        return (
          <Link
            key={item.href}
            to={item.href}
            aria-current={isActive ? 'page' : undefined}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              textDecoration: 'none',
              color: isActive ? 'var(--bone)' : 'var(--bone-dim)',
              fontFamily: 'var(--serif)',
              fontSize: 17,
              lineHeight: 1,
              transition: 'color 180ms var(--ease)',
            }}
          >
            {item.label}
            {/* Active = a single copper underdot (the brand's activity signal),
                reserved space when idle so the bar never shifts. */}
            <span aria-hidden style={{
              width: 5,
              height: 5,
              background: isActive ? 'var(--warm)' : 'transparent',
              transition: 'background 180ms var(--ease)',
            }} />
          </Link>
        );
      })}
      </div>
    </nav>
  );
}

export default BottomNav;
