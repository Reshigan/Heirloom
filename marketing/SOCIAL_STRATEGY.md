# Social media strategy — built on the Ask loop

Supersedes the broadcast plan in `PLAYBOOK.md` §4 for social. The positioning
and voice rules in `brand/BRAND.md` and `automation/src/voice.ts` still apply.
Product reference: `docs/ASK_LOOP_SPEC.md`.

## The diagnosis

The content engine posts brand copy to accounts with almost no followers.
`automation/GROWTH.md` already says why that fails: no engagement signal, so
no distribution. More posts will not fix it.

The second problem was the product. A post could only say "sign up and start
an archive", which is a large, vague request. There was nothing a reader could
do in one minute.

## The change

Every post now carries one action a reader can finish tonight: send one
question to one relative. The post supplies the question. The link opens the
ask page with that question already filled in:

```
https://heirloom.blue/signup?redirect=%2Fask%3Fq%3D<url-encoded question>&ref=<channel>
```

`ref` is recorded as the signup source by the existing attribution
(`frontend/src/lib/attribution.ts`), so each channel can be judged on signups
and not on likes.

The product then does the distribution. One ask puts a link in a family chat.
Everyone who opens the answer sees "Ask them a question". Social media starts
families; the link spreads inside and between them.

## Channels, in priority order

| # | Channel | Role | Who does it |
|---|---|---|---|
| 1 | WhatsApp, inside the product | The loop itself. Not a marketing channel to post to, the place the link travels. | Product |
| 2 | Instagram Reels and TikTok | Reach. Short video is the only organic format that reaches people who do not follow you. | A person on camera |
| 3 | Facebook Groups | Trust. Genealogy, family history, carers, "sandwich generation" groups. Take part as a person, never as the Page. | A person, 15 minutes a day |
| 4 | Facebook and Instagram ads | Scale, only after the numbers below are met. | Paid |
| 5 | Pinterest | Slow search traffic for question lists. | Automated |
| 6 | Bluesky and the Facebook Page | Keep the archive of posts alive. Do not expect growth from them. | Existing engine |

## What to post

Four formats. All of them end on a question the viewer can send.

1. **The question of the week.** One question on screen, one line on why it
   is worth asking, the link. Fifty-two a year, drawn from `starter_prompts`.
   This is the format the engine can automate.
2. **"I asked my mother one question."** A real person plays a real answer and
   reacts to it. Fifteen to forty seconds. This is the format that earns reach
   and it cannot be automated. Start with the founder's own family.
3. **The answer, as audio.** A twenty-second clip of a real answer over a
   still photograph, with captions. Only ever with the written consent of the
   person speaking and the person who asked. Answers are end-to-end
   encrypted, so a clip can only come from a family that chooses to send one.
4. **The list.** "Ten questions to ask your father while you can sit with
   him." Carousel on Instagram, pin on Pinterest, article on the site. Each
   question is its own deep link.

Say the privacy claim plainly and often, because it is true and rare: the
question and the answer are encrypted on the family's own devices and the
company cannot open them.

Rules that do not bend: no invented statistics, no fabricated families or
testimonials, no urgency, no grief as bait. These are already in `voice.ts`.
An actor reading a scripted "grandmother" breaks them.

## The calendar

Weekly rhythm, small enough for one person:

- Monday: question of the week, all channels, automated.
- Wednesday: one on-camera video.
- Friday: one answer clip, or a list.
- Daily: fifteen minutes in three Facebook groups, answering other people.

Seasonal peaks get four weeks of lead-in and the gift framing ("the gift is a
year of their stories"): Mother's Day, Father's Day, Grandparents Day, and the
December holidays, when families are in one room.

## Paid

Do not spend until the loop holds on organic traffic. The gate:

- At least 40% of asks are answered within seven days.
- At least one new signup for every four answered asks.

If the gate is met, start at a small daily budget on Meta, one audience
(adults 35 to 60 with a living parent), creative is format 2 or 3, the landing
page is the pre-filled ask link. Judge on cost per answered ask. A signup that
never sends a question is worth nothing.

If the gate is not met, the problem is in the product and advertising will
only buy the same failure faster.

## What to stop

- Six automated posts a day. Cut to the Monday post plus the list format.
- Cold outreach to creators from the same sending domain as account and
  inheritance mail. It puts the mail that matters at risk.
- Describing the product in its own vocabulary on social. A cold reader needs
  "ask your mother a question and keep her answer", not the archive.

## Numbers to watch, weekly

| Number | Source |
|---|---|
| Asks created | `asks` |
| Share of asks answered in 7 days | `asks.answered_at` |
| Replies per answered ask | `ask_replies` |
| Signups by `ref` | `users.signup_source` |
| Visits by `ref` and path | `site_visits` |

None of these is on the admin scoreboard yet. That is the first follow-up.

## First thirty days

1. Week 1: deploy the loop. The founder sends ten asks to their own family
   and fixes whatever confuses the oldest person who answers.
2. Week 2: twenty people outside the team use it. Watch the answer rate.
3. Week 3: first three on-camera videos, first question-of-the-week posts
   with deep links.
4. Week 4: read the numbers against the paid gate. Decide.
