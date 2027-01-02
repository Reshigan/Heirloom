import { Helmet } from 'react-helmet-async';
import { OlderArchive, PublicPage } from '../components/PublicPage';

const META_TITLE = 'Privacy';
const META_DESCRIPTION = "How Heirloom protects your family's stories.";
const OG_IMAGE = 'https://heirloom.blue/og-image.png?v=20270102';
const CANONICAL = 'https://heirloom.blue/privacy';
const LAST_UPDATED = '29 December 2026';
const POLICY_VERSION = 'version 3.3';

const SECTIONS = [
  {
    h: 'Questions you ask by link are sealed before they reach us.',
    b: "When you ask someone a question, the question, their name, the recording, any written-down words and the replies are encrypted on the phone or computer they come from. The key travels in the link itself and is never sent to us, so we cannot open them: not to read, not to hear, not if asked. Anyone holding the link can, so choose who you share it with. If you make a recovery code, we store a copy of your keys locked with it. We never receive the code. If you lose the code, the link and the device, we cannot recover the answer. If your app writes a spoken answer down, that happens on your own device. For your account we keep your name, your email address and, if you allow notifications, a token that lets us reach your phone. If you make a page for someone to keep, it is sealed the same way, with a key of its own in its link. For each question we can see when it was asked and answered, whether the person agreed to have it printed, and whether it is closed to more questions, but not why. If your first question follows an answer another family shared with you, we note which account that was, to count how Heirloom spreads; neither family is shown it. If a question is a child’s, you hold the account: the child’s name and voice are sealed with the question, and a child’s voice is only recorded after a parent or guardian agrees. This applies to questions asked by link; the points about the older family archive, below, describe everything else you store here.",
  },
  {
    h: 'You can always download everything.',
    b: 'Full export in plain text + original photographs + voice WAV files. No proprietary format. Available on demand, free at all tiers. You own this.',
  },
  {
    h: 'We never sell, share, or advertise.',
    b: 'No third-party trackers, no ad pixels, no analytics that identify individuals. Aggregate metrics only, in service of operating the platform. Pinky promise, and a standing commitment.',
  },
  {
    h: 'You can ask us to forget you.',
    b: 'Delete the account outright and the purge runs that moment — rows, files, payment record. Or schedule it, and the account sits archived and recoverable for 90 days first, because grief sometimes asks for things grief later regrets. Either way you are out of the last nightly backup within 35 days. Content you gave to a thread remains in it under whatever recipient grants you set.',
  },
];

// About the older archive of entries and letters, not about questions sent by link.
const OLDER = [
  {
    h: 'Your entries are private to your thread.',
    b: 'Your data is stored on infrastructure that encrypts it at rest, and moves only over encrypted connections. The body of every entry is sealed again on top of that, by us, with a key held outside the database. Access is controlled by your account and your thread membership — no one outside the thread can read it. We operate that infrastructure, so this is not end-to-end or zero-knowledge encryption: the platform holds the keys. We never read your prose as a matter of policy, and if we are subpoenaed we hand over only what is genuinely demanded. The security page lists exactly what we have built and what we have not.',
  },
  {
    h: 'The thread is built to outlive the company.',
    b: 'We intend the thread to outlast the company: Founder-tier payments are earmarked to fund a successor non-profit, and we commit to open-source export tooling and an independent mirror in any wind-down. We do not promise immortality — these are commitments, and some are still being built. What is live today is the full plain-text export below: any family can download a complete, portable copy at any time, in a format that needs nothing from us to open.',
  },
  {
    h: 'Time-locked entries stay locked.',
    b: "A sealed note stays sealed until its release-condition is met — a date, a member's verified age, an author's verified death. The release is enforced server-side: until the condition is satisfied, the contents are withheld from recipients, and we do not surface them.",
  },
];

export function Privacy() {
  return (
    <PublicPage doc title="Seven things you should know">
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
      <p>Last updated {LAST_UPDATED}, {POLICY_VERSION}.</p>
    </PublicPage>
  );
}
