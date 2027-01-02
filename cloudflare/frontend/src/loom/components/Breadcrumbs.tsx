import { Link } from 'react-router-dom';
import { HLogo } from './HLogo';

/**
 * Where a page of the older archive sits: the name of the product, which goes
 * home, then the one step above this page if there is one. The page's own
 * heading says where you are, so the last step is left to screen readers.
 */
export interface Crumb {
  label: string;
  to?: string; // omit on the final (current) crumb
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  const home = trail[0]?.to ?? '/';
  const between = trail.slice(1, -1);
  return (
    <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
      <HLogo size="sm" wordmark href={home} />
      {between.map((c) => (c.to ? <Link key={c.label} to={c.to} style={{ whiteSpace: 'nowrap' }}>{cap(c.label)}</Link> : null))}
      <span className="sr-only" aria-current="page">{cap(trail[trail.length - 1]?.label ?? '')}</span>
    </nav>
  );
}

export default Breadcrumbs;
