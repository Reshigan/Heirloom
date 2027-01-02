# Heirloom — Project Memory (CLAUDE.md)

> Heirloom is **the Deep** — the deep water a family keeps the conversation in across
> generations: a perpetual, append-only, multi-author, multi-generational archive owned by a
> bloodline, not a single user. First line on the website: "Ask your mother a question. Hear her answer."; in the app: "Ask someone you love one question." The durability proof
> *"Start your family's thousand-year thread"* stays true but is **demoted to a proof-point —
> never the first thing anyone reads** (see brand/BRAND.md §3). Web at `heirloom.blue` +
> installable PWA. The authoritative design constitution is [ART_DIRECTION.md](ART_DIRECTION.md)
> — read it before touching UI.
>
> **Brand: The Deep.** The surface a member uses is deep water (ground `#070d14`), and the
> Deep is the internal name of the dark water surface; no screen says it. The word "cloth" is retired from user
> copy. There is one mark: an amber dot and three bone rings, drawn the way the product draws a voice (its levels follow the word "Heirloom" and are not yet a recording), cut by
> `node brand/mark/make.mjs` into `brand/identity/` and carried into the site by
> `node brand/render.mjs`. Nothing draws it by hand. Internally the rendering subsystem keeps its
> `Cloth*`/`loom` names and `/loom/*` routes: those are code, not copy.

## What is sold (January 2027)

One thing: a printed book of a relative's answers. Headline: "A book of your mother's answers, in her own voice."
Money line: "Asking is free. You pay once, only for the book." Asking, answering, listening, replying, keeping,
downloading and printing at home are free for ever; nothing renews. Decided prices, postage included: US $79,
UK £59, AU A$119, ZA R999; second copy $39, £29, A$59, R549. They are **not published until the printer quotes
are in**: `cloudflare/frontend/src/lib/bookOffer.ts` holds them with `PRICES_PUBLISHED = false`, and the promises
the Terms and the book page (`/book-of-answers`) share. Plans, gift vouchers, the colour book and the influencer
scheme are off sale (`cloudflare/worker/src/lib/offSale.ts`); existing subscribers keep what they have. There is
no checkout: the first books are sold by hand. At ten answers a member asks for the book on the book page
(copies and country, no relative's name: `POST /api/asks/book-request`, table `book_requests`); a person writes back by email
about price, address and payment, from the list at `GET /api/admin/book-requests`. The book is set in spreads: the
question alone on the left page, the words and the play code on the right (`cloudflare/frontend/src/lib/bookSpread.ts`).

## The public site (2 January 2027)

The pages a visitor sees before they are a member have their own design, and the design constitution below does
not apply to them: home, `/book-of-answers`, sign in, sign up, and every page made with `PublicPage` (contact, terms,
privacy, security, password, email and invitation pages). Code: `cloudflare/frontend/src/site/` (`Site.tsx`, `site.css`).

- **Idea:** the voice letter, the record people once cut in a booth and posted home. The question is on the label and
  the voice is the groove (`Disc`, drawn with the app's own `ringRadius`). On the home page the label prints what the
  visitor types, and the grooves become their voice if they say it aloud.
- **Colour:** each band is a sleeve, `data-sleeve="pink | marigold | plum | green | white"`, which sets the tokens the
  forms already read. One filled button a screen: red on light sleeves, marigold on dark ones.
- **Type:** Besley 800 for headings, Hanken Grotesk for everything else. Nothing under 16px.
- **Message:** "Ask your mother a question. Hear her answer." Say what happens in short plain sentences. Always say
  that the asker makes an account and the person asked does not, and that they can say no. No guilt, no death, no
  invented people unless labelled as an example, no price until `PRICES_PUBLISHED`.
- **Ground:** `useSite()` and `public/theme-boot.js` set `data-site` on `<html>`, and no water runs. A new public
  address must be added to the list in `theme-boot.js`, or its first paint is dark.
- **Pictures:** `SITE=http://localhost:3000 node brand/render.mjs` cuts the home link card, the two post pictures and
  the install screenshots from the running site.

### Member screens (2 January 2027)

People, Ask, one person, everyone together, the asker's view of an answer, Keep, You and Billing share the site's look:
give `ClothShell` a `sleeve` (`src/site/member.css`). The constitution below now covers the older archive (`/loom/*` and its
rooms, dark water) only; the page a relative opens, her lasting page and the printed book stay on paper.

- **A person is a record in a sleeve.** `sleeveOf(name)` gives one of four colours from the name, used on the shelf and as
  the ground of their page. The grooves are their own voice; with no voice they are plain circles (`STILL`), never invented.
- **Calm elsewhere:** You, Keep and Billing are white; Ask is pink, as the home page. One filled button a screen.
- **You** (`/settings`, `pages/You.tsx`) is the account page. Once `/archive` has been opened, the same address shows the
  archive's longer `Settings.tsx`.
- **Words:** sizes are in rem; the size chosen under You scales the root. Stronger contrast turns every light sleeve white.
- **Store badges** (`StoreBadges` in `Site.tsx`, files in `public/badges/`, the stores' own artwork, unaltered) sit in the
  site's foot. Each shows only once its `url` is filled in, which is when the app can be downloaded.

## Repository map

| Path | Stack | What it is |
|---|---|---|
| **`cloudflare/frontend/`** ⭐ | React 18 + Vite + TS + Tailwind | **THE LIVE, DEPLOYED web app + PWA.** Deployed to Cloudflare Pages via `.github/workflows/deploy-cloudflare.yml`. The `src/loom/` subsystem is the canonical Deep interface — `WaterCanvas` (the deep-water home surface, seeded by member dyes), `Filament` (the quiet token-woven ambient ground), `ClothShell`, `ClothBackdrop`, and room components. **This is the tree to edit for product/UX work.** |
| `cloudflare/worker/`, `cloudflare/` ⭐ | Workers, D1/R2/KV | **THE LIVE EDGE API — single source of truth for all server behaviour.** D1 schema + migrations live here; the deployed app talks only to this. Soft-delete/append-only, encryption, billing, moderation all live in `src/routes/`. |
| `mobile/` | Capacitor | Native shells. |
| `marketing/automation/` | TS + tsx + Anthropic SDK + zod | **Autonomous content engine** — daily generate + multi-platform post. Runs via GitHub Actions. |
| `scripts/` | Node | Asset/video/social generation. |

## Design constitution (full detail in ART_DIRECTION.md)

The interface is built on **the Deep** — a living water surface (`WaterCanvas`, seeded by the
family's member dyes) with a quiet token-woven ambient ground (`Filament`). The Deep is the home
surface. Everything else (ask, answer, people, book, settings) sits on top of it via
`ClothShell` + `ClothBackdrop`.

**The five rules:**
1. Type is the hero. Fraunces is for display only, 24px and up (it turns unreadable smaller; token `--font-display`/`--serif-display`). Source Serif 4 is everything else: body, buttons, labels, fields (token `--serif`/`--font-body`). JetBrains Mono (`--mono`) is for the recovery code and nothing else. Sentence case; no tracked capitals.
2. One colour has emotion. Amber `#e0a062` is on a voice (the dot, the rings already heard) and on the one filled main button of a screen, and nowhere else. It is not a user choice. Links, numbers and warnings are bone; a link has an underline.
3. Negative space is the composition.
4. Motion has meaning or it's removed. One curve `cubic-bezier(0.16,1,0.3,1)`; durations 180/360/720/1400ms only. The relative's answer page has no entrance motion.
5. Outside time. If a visual move signals "this is 2026," cut it.

**The dark ground** (the older archive; canonical in `src/styles/globals.css`): ground `--ink #070d14`, text `--bone #f2e6d0`, amber `--warm #e0a062`. Secondary text on the ask pages and the home page is one solid colour, `#ccc3b2` (`.qa` and `.fa-page` set `--bone-dim`/`--bone-faint` to it); do not add opacity tiers of bone for text. The water is held no lighter than `#1f3a4a` in its shader. Tailwind utility classes (`text-paper`/`bg-gold`/`font-display`) read from `tailwind.config.js`, NOT globals.css: keep both in sync.

**Paper** is for the person who did not choose the product and for what prints: the page a relative opens from a message (`/q/:token`, class `qa-paper` in `src/voice/voice.css`), its link card, and the book preview (`src/pages/AskBook.tsx`). Paper `#f4ecdc`, ink `#070d14`, second ink `#3d382f`, voice brown `#8a4f1c` (the dot and the part of a voice already heard, on a screen; in print everything is ink), rule `rgba(7,13,20,0.46)` (3.1:1); the main button is filled ink with a paper label. The bottom bar (`BottomNav`) is hidden on paper routes. No water is mounted on a paper page (`src/lib/paper.ts`, `ClothBackdrop`). The asker opening their own link sees a member screen.

**The wordmark** is "Heirloom" in Fraunces 400, capital H then lowercase, tracking -0.01em, bone on dark and `#070d14` on paper, never amber or dimmed. `HLogo` draws the mark (small cut at 24px and under) and the wordmark; use it and nothing else. Fields and buttons are square with 2px lines; targets are at least 48px. Full rules: `brand/BRAND.md` sections 6 and 8.

**The 10-stop natural-dye palette** (`src/loom/dye.ts`) is the family's identity system — each member
owns a dye that travels as signal: left-margin thread (3px left-border). Dyes are signal only — no dye backgrounds, buttons, or fills.
Held for the owner's decision. On the web a person is now shown by their sleeve; the 3px stripe beside a person remains in the iPhone and Android apps. Its dye
is hashed off the person's name, the same on web, iPhone and Android (`personDye` in `src/loom/dye.ts`).

**Anti-patterns (kill on sight):**
- Glassmorphism, frosted glass, blurred backgrounds
- Gradient meshes, conic gradients, animated noise
- Icon libraries — the product has no icons; the mark from `brand/identity/` is the only glyph
- Decorative emoji
- Loading spinners — use the `ProgressHair` hairline progress bar
- Toast notifications — inline status only
- Avatar circles / `rounded-full` identity chips
- Any motion that doesn't carry information

> `STITCH_BRIEF.md` in the repo root is a legacy design-tool directive (for Google Stitch) and
> is **no longer the authoritative spec**. Ignore it.

> ⚠️ The **`cloudflare/frontend/src/loom/`** subsystem is the canonical product implementation.
> `WaterCanvas` renders the Deep (deep water, seeded by member dyes). `Filament` is the quiet
> token-woven ambient ground (no glow). `ClothShell` is the app
> chrome. `ClothBackdrop` is the global ambient surface layer. When building new screens, extend
> these — the web member pages have one four-word bottom bar (`BottomNav`); add no other navigation.

## Commands

```bash
# Frontend — EDIT cloudflare/frontend (the deployed tree)
cd cloudflare/frontend && npm run dev   # vite dev server
npm run build                           # tsc && vite build = the typecheck/launch gate (currently clean)

# Worker (canonical edge API)
cd cloudflare/worker && npx tsc --noEmit   # typecheck gate (currently clean)

# Marketing automation (see marketing/PLAYBOOK.md + marketing/automation/README.md)
cd marketing/automation
npm run preview                   # DRY RUN — writes output/, posts nothing. Safe.
npm run daily                     # generate + post for real (needs platform secrets)
npm run typecheck
```

## Testing — current reality

- **Live frontend (`cloudflare/frontend`):** `tsc --noEmit` / `npm run build` pass clean (0 errors). `node scripts/check-voice-shape.mjs` pins the ring radii the web and both phones share. Component tests TBD.
- **Worker:** `cloudflare/worker/src/__tests__/utils.test.ts`; typecheck via `npx tsc --noEmit`.
- Verify before claiming done: run the actual command and read the output. No "should pass."

## Marketing automation — how it works

Pipeline: `themes.ts` (52-week + seasonal calendar) → `generate.ts` (source post, Claude/Llama via Cloudflare Workers AI) →
`variants.ts` (per-platform) → `post.ts` (direct Facebook + Bluesky API). The engine posts to
**TWO surfaces only — Facebook and Bluesky**; everything else was retired. Single entrypoint
`src/run.ts` (subcommands: generate, post, daily, preview, metrics). CI:
`.github/workflows/social-autopost.yml` runs daily 14:00 UTC. All creds are optional env — absent
creds → that platform is skipped (graceful). `ANTHROPIC_API_KEY` (or `CLOUDFLARE_API_TOKEN` +
`CLOUDFLARE_ACCOUNT_ID` for the free Workers AI path) is the only hard requirement for generation.

## Conventions

- TS strict throughout. Pages are lazy-loaded in `App.tsx` (Landing eager). Auth via `useAuthStore` (Zustand).
- Match the surrounding file's idiom. Canonical user-facing vocabulary is the words the screens use: ask, answer, listen, your people, book, recovery code. Code/component names keep the `Cloth*`/`loom` lineage.
- Extend the Deep system (`WaterCanvas`, `Filament`, `ClothShell`, `ClothBackdrop`, room components) rather than building outside it.
