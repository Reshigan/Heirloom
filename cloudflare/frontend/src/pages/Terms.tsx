import { Helmet } from 'react-helmet-async';
import { OlderArchive, PublicPage } from '../components/PublicPage';
import { FREE_FOR_EVER, IF_WE_CLOSE, MONEY_RULES } from '../lib/bookOffer';

const META_TITLE = 'Terms';
const META_DESCRIPTION = 'Terms of use for Heirloom.';
const OG_IMAGE = 'https://heirloom.blue/og-image.png?v=20270102';
const CANONICAL = 'https://heirloom.blue/terms';

// The sections on what is free, the book, closing and plans are the book promises (lib/bookOffer.ts, shared with
// /book-of-answers). NOT YET REVIEWED BY A LAWYER: plain words only, nothing legal invented beyond the owner's decision.
const SECTIONS = [
  {
    h: 'You write. We hold it.',
    b: 'Your entries are yours. You grant Heirloom only the technical permission needed to store, encrypt, replicate, and present them back to the people you\'ve authorized. We claim no rights beyond that.',
  },
  {
    h: 'What is free, for ever.',
    b: FREE_FOR_EVER,
  },
  {
    h: 'The book, and your money.',
    b: `The one thing Heirloom sells is a printed book of the answers. ${MONEY_RULES.join(' ')}`,
  },
  {
    h: 'If Heirloom closes.',
    b: IF_WE_CLOSE,
  },
  {
    h: 'If you already pay for a plan.',
    b: 'Plans are no longer sold. If you already pay for one, it carries on as it is until you cancel it, and cancelling never deletes anything you keep here.',
  },
  {
    h: 'Conduct.',
    b: 'Threads are private by default. We do not moderate private prose. We do moderate public-historian opt-in entries for the usual reasons (illegality, abuse). We reserve the right to suspend accounts that publish abusive material to the open archive.',
  },
  {
    h: 'Disputes and venue.',
    b: 'Governed by the laws of the State of Delaware, USA. Disputes are arbitrated. Class actions are not waived; we do not believe in those waivers.',
  },
];

// About the older archive of entries and letters, not about questions sent by link.
const OLDER = [
  {
    h: 'Append-only, with grace.',
    b: 'Entries cannot be silently edited. For 30 days the original author may correct an entry in place; after that, every change is kept as a visible amendment, not a silent rewrite. A deleted entry is recoverable for 7 days, then it is released. Beyond these windows the entry stands until the Deep\'s end-of-time.',
  },
  {
    h: 'Members and successors.',
    b: 'You may invite members and designate successors. Roles are granular: author, reader, future-member, legacy contact, successor. The succession order is binding and visible in the audit log.',
  },
  {
    h: 'The dead-man\'s switch.',
    b: 'You may arm a check-in interval. Missed check-ins raise warnings across a grace period; after sustained silence the switch enters a triggered state and the legacy contacts you have verified are asked to confirm your passing. Only their confirmation — or, as a last-resort backstop, a prolonged stretch of continued silence — passes administrative authority to your designated successor and releases entries set to open "on death."',
  },
];

export function Terms() {
  return (
    <PublicPage doc title="What we owe each other">
      <Helmet>
        <title>{`${META_TITLE} · Heirloom`}</title>
        <meta name="description" content={META_DESCRIPTION} />
        <meta property="og:title" content={META_TITLE} />
        <meta property="og:description" content={META_DESCRIPTION} />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={CANONICAL} />
        <meta property="og:image" content={OG_IMAGE} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content={OG_IMAGE} />
        <link rel="canonical" href={CANONICAL} />
      </Helmet>
      {SECTIONS.map((s) => <section key={s.h}><h2>{s.h}</h2><p>{s.b}</p></section>)}
      <OlderArchive sections={OLDER} />
    </PublicPage>
  );
}
