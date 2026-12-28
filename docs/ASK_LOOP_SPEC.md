# The Ask loop — build spec

Status: v1 built on branch `feat/ask-loop`. Not deployed.

## Why

Heirloom has an archive and no reason to open it today. Nothing in the product
makes one family member pull another in. The Ask loop is the one mechanic the
rest of the product should hang from:

1. A member asks an older relative one question.
2. The relative answers by voice from a link. No account, no app, no password.
3. The asker is told the answer has arrived.
4. The family listens on the same link and leaves a reply.
5. Everyone who listens is offered the chance to ask their own relative.

Step 2 is the point. The person whose stories matter most is the person least
likely to sign up for anything. Every other creation flow in the product needs
an account first.

## The unit is a link

One ask has one unguessable link, `heirloom.blue/q/<token>`. The same link is
the answer page before it is answered and the listening page after. It is
shared the way families already talk: WhatsApp, SMS, any share sheet. Email is
not required at any step.

## Screens

Two, plus one entry link.

| Route | Who | What |
|---|---|---|
| `/ask` | signed-in member | Write or pick a question, name the relative, get the link, share it. Below: the member's asks and whether each has been answered. |
| `/q/:token` | anyone with the link | Unanswered: the question, one record button, or type instead. Answered: the question, the recording or text, replies, a reply box, and "Ask someone in your family a question". |

Copy on `/q/:token` is plain English. The reader is a cold visitor, often
elderly, arriving from a chat message. No product vocabulary. Body text is
18px or larger and every control is at least 48px tall.

## API

Mounted at `/api/asks`. Routes under `/public` need no auth and are rate
limited per IP.

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /api/asks` | yes | Create. Body `{ question, toName }`. Returns `{ ask: { id, token, url } }`. Max 20 a day per user. |
| `GET /api/asks` | yes | The caller's asks, newest first, with reply counts. |
| `DELETE /api/asks/:id` | yes | Revoke. The link stops working and the audio is removed from storage. |
| `GET /api/asks/public/:token` | no | The ask, the answer if any, the replies. |
| `POST /api/asks/public/:token/answer` | no | Answer once. Either an `audio/*` body up to 10 MB, or JSON `{ text }`. Emails the asker. |
| `GET /api/asks/public/:token/audio` | no | The recording. Honours `Range`. |
| `POST /api/asks/public/:token/replies` | no | Body `{ name, body }`. Only after the ask is answered. Max 50 per ask. |

## Data

Migration `0077_asks.sql`: tables `asks` and `ask_replies`. Audio lives in R2
at `asks/<ask id>`.

The loop is deliberately self-contained. It does not write `thread_entries` or
`voice_recordings`: those need an account for the author, and their file
routes only serve the owner.

## Privacy and abuse

- Encrypted at rest. The question, the names, the typed answer, every reply
  and the recording are AES-256-GCM encrypted with `ENCRYPTION_MASTER_KEY`
  before they reach D1 or R2. With no key configured the routes return `503`
  and store nothing.
- This is not end-to-end encryption. The platform holds the key, the same
  position the privacy page takes for the rest of the product. End-to-end is
  possible for this loop by carrying a key in the link fragment; the cost is
  that the asker can only open answers on a device that has the link.
- Responses are `no-store` and the page sends no referrer.
- Access is by possession of the link, the same model as the existing shared
  note (`/note/:token`). Tokens are 96 random bits. Pages are `noindex`.
- The asker can revoke an ask. Revoking deletes the recording.
- An ask can be answered once. A second attempt gets `409`.
- Upload size is checked from `Content-Length` and again from the bytes read.
- Text lengths are capped: question 300, name 60, typed answer 5000, reply 500.

## Known limits of v1

- Recordings are stored as the browser made them (WebM/Opus on Chrome and
  Android, MP4/AAC on iOS). Older Safari cannot play WebM. No transcoding.
- No transcript.
- Answers do not appear in the family archive, the feed, or the printed book.
- The recording is decrypted whole on each request. Fine at 10 MB, not beyond.
- Anyone holding the link before it is answered can answer it.
- Replies are not moderated beyond length and count caps.

## Next, in order

1. Put answered asks into the archive as entries by the relative, so they
   reach the feed and the book.
2. Weekly nudge: "ask the next question", honouring email preferences.
3. Push notification to the asker alongside the email.
4. Transcribe with the Workers AI Whisper binding already in the worker.
5. Make `/ask` the first thing a new account does, ahead of the current
   onboarding.

## Measure

`asks` created, share of asks answered, median time to answer, replies per
answered ask, signups arriving from `/q/*`. Until these are tracked, the loop
cannot be judged.
