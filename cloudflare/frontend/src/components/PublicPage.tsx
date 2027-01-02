import type { ReactNode } from 'react';
import { ClothShell } from '../loom/components/ClothShell';
import { SiteFoot, SiteNav, useSite } from '../site/Site';

/**
 * Every public page that is not the home page or the book: one heading, one
 * column, the same header as Sign in. `doc` is the wider column for reading.
 */
export function PublicPage({ title, sub, doc = false, children }: { title: string; sub?: ReactNode; doc?: boolean; children?: ReactNode }) {
  useSite();
  return (
    <ClothShell noTopbar>
      <div className="fa-page fa-auth site" data-sleeve={doc ? 'white' : 'pink'}>
        <SiteNav />
        <div className={doc ? 'fa-auth-col fa-doc' : 'fa-auth-col'}>
          <h1 className="fa-auth-h1">{title}</h1>
          {sub ? <p className="fa-lede">{sub}</p> : null}
          {children}
        </div>
        <SiteFoot />
      </div>
    </ClothShell>
  );
}

/** The rules of the archive some members kept before questions by link. Set apart, so nobody reads them as the rules for a question. */
export function OlderArchive({ sections }: { sections: { h: string; b: string }[] }) {
  return (
    <div className="site-older">
      <h2>If you also use the older family archive</h2>
      <p>Some members wrote entries and letters here before questions could be sent by link. These points are about those, and not about a question or its answer.</p>
      {sections.map((s) => <section key={s.h}><h3>{s.h}</h3><p>{s.b}</p></section>)}
    </div>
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
