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

One ask has one unguessable link, `heirloom.blue/q/<token>#<key>`. The same
link is the answer page before it is answered and the listening page after. It
is shared the way families already talk: WhatsApp, SMS, any share sheet. Email
is not required at any step.

The part after the `#` is the encryption key. Browsers never send a fragment
to a server, so the link is both the address and the only thing that can open
what is at it.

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
limited per IP. Every content field is ciphertext made in a browser
(`e2e:v1:` + base64 of iv and AES-256-GCM output). The server rejects
anything else with `400`.

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /api/asks` | yes | Create. Body `{ question, toName }`, both sealed. Returns `{ ask: { id, token } }`. The client builds the link. Max 20 a day per user. |
| `GET /api/asks` | yes | The caller's asks, newest first, sealed, with reply counts. |
| `DELETE /api/asks/:id` | yes | Revoke. The link stops working and the recording is removed from storage. |
| `GET /api/asks/public/:token` | no | The ask, the answer if any, the replies. Sealed. |
| `POST /api/asks/public/:token/answer` | no | Answer once. Either a sealed recording as `application/octet-stream` with `?type=audio/...`, up to 10 MB, or JSON `{ text }` sealed. Emails the asker. |
| `GET /api/asks/public/:token/audio` | no | The sealed recording, whole. |
| `POST /api/asks/public/:token/replies` | no | Body `{ name, body }`, both sealed. Only after the ask is answered. Max 50 per ask. |

## Data

Migration `0077_asks.sql`: tables `asks` and `ask_replies`. Audio lives in R2
at `asks/<ask id>`. All of it is ciphertext.

The loop is deliberately self-contained. It does not write `thread_entries` or
`voice_recordings`: those need an account for the author, and their file
routes only serve the owner.

## Encryption

End to end. Code: `cloudflare/frontend/src/lib/askCrypto.ts`.

- The asker's browser makes a random 256-bit key for each ask.
- The key goes in the link fragment and in that device's `localStorage`.
  It is never sent to the server and the server has no copy.
- The question, the relative's name, the typed answer, every reply and the
  recording are encrypted in the browser before upload and decrypted in the
  browser after download.
- The server stores and returns blobs. It cannot read a question, transcribe
  an answer, moderate a reply, or quote anything in an email.

What the server does know: who asked, when, whether an ask was answered and
when, how many replies it has, the recording's size and media type, the
asker's first name, and the IP addresses of requests.

What follows from this:

- The answered email says only that an answer exists and points to `/ask`.
- The asker's list opens only on the device that made the ask. On any other
  device it shows the date and status, and says where to open it.
- If the asker clears that browser's storage and has lost the link, the
  content cannot be recovered by anyone, including us.
- Anyone given the whole link can open the ask. Sharing the link is sharing
  the key.

## Privacy and abuse

- Tokens are 96 random bits. Pages are `noindex` and send no referrer.
  Responses are `no-store`. Error reports have URL fragments removed.
- The link preview shown by chat apps is generic. It cannot show the
  question, since the server cannot read it.
- The asker can revoke an ask. Revoking deletes the recording.
- An ask can be answered once. A second attempt gets `409`.
- Upload size is checked from `Content-Length` and again from the bytes read.
- Plaintext lengths are capped in the client (question 300, name 60, typed
  answer 5000, reply 500); the server caps the matching ciphertext size.

## The weekly question

`cloudflare/worker/src/crons/ask-nudge.ts`, run in the Sunday cron block.
Members who have asked before, have not asked in six days, have a verified
address and have not turned off content prompts get one mail with one question
from the public starter list. Its button opens `/ask?q=<question>`. On `/ask`,
people asked before appear as one-tap choices. The job knows nothing about
what was asked or of whom. At most one mail a week per member
(`ask_nudges`).

## Push first, mail as fallback

Both notices to the asker (answered, weekly question) go as a push
notification when the member has a registered device, and as mail only when
they have none. A push opens the app on the device that holds the key; a mail
often opens somewhere that cannot read the answer. "Sent" means queued for a
device, not confirmed delivered. The answering relative is never notified by
either: the asker's own message carries the link.

## The book

`/ask/book` lays out every answered question the device can open as a book:
typed answers as prose, spoken answers as a QR code that opens the recording,
replies beneath. The browser's print dialog prints it or saves a PDF. It is
assembled on the member's device, because no server can read the answers, and
it is free.

The codes carry the link, and the link carries the key. A printed book
therefore opens its own recordings, and should be treated as the family's.

## Known limits of v1

- Recordings are stored as the browser made them (WebM/Opus on Chrome and
  Android, MP4/AAC on iOS). Older Safari cannot play WebM. No transcoding.
- No transcript, and none is possible on the server.
- Answers do not appear in the family archive or the feed. The book is a
  browser print, not a bound hardcover order.
- The recording is downloaded and decrypted whole before it plays. Fine at
  10 MB on a phone, not far beyond.
- An asker's keys do not follow them to a second device.
- Replies cannot be moderated by the server.
- Anyone holding the link before it is answered can answer it.

## Next, in order

1. Let the asker save an answer into the family archive from their own
   device, so it reaches the feed and the book. The server cannot do this.
2. A bound hardcover of the book, ordered from the member's device.
3. Push notification to the asker alongside the email.
4. Sync an asker's keys across their devices with a per-account key the
   server cannot read.
5. Make `/ask` the first thing a new account does, ahead of the current
   onboarding.

## Measure

`asks` created, share of asks answered, median time to answer, replies per
answered ask, signups arriving from `/q/*`. Until these are tracked, the loop
cannot be judged.
