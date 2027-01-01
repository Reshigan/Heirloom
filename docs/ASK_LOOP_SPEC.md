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

| Route | Who | What |
|---|---|---|
| `/` and `/?q=` | anyone | The question form, before any account. A visitor can say the question aloud; it waits in the tab through signup. `/ask?q=` sends signed-out visitors here. |
| `/ask` | member | Home. An answer nobody has heard comes first, then people with the shape of their voice. |
| `/ask/new` | member | Who, a question about that person, an optional reason, an optional recording of the asker, then the message and link. |
| `/ask/voices`, `/ask/voices/:id` | member | Everyone together, or one person. The id is one of that person's asks, so no name reaches the address. |
| `/ask/keep` | member | The recovery code, and one file with every answer. |
| `/ask/book` | member | The printable book. |
| `/q/:token` | anyone with the link | Unanswered: hear the asker, record, type, or decline. The answerer returning: what was said back comes first. Family: listen, then reply. |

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
| `PUT /api/asks/:id/question` | yes | The asker's own voice asking, sealed, until answered. |
| `GET`, `PUT /api/asks/backup` | yes | The member's keys, locked with their recovery code. `GET` returns `{blob, version}` (0 when there is none). `PUT` sends back the version it read, and gets 409 if another device has saved since. |
| `GET /api/asks` | yes | The caller's asks, newest first, sealed, with reply counts. |
| `DELETE /api/asks/:id` | yes | Revoke. The link stops working and the recording is removed from storage. |
| `GET /api/asks/public/:token` | no | The ask, the answer if any, the replies. Sealed. |
| `POST /api/asks/public/:token/answer` | no | Answer once. Either a sealed recording as `application/octet-stream` with `?type=audio/...`, up to 10 MB, or JSON `{ text }` sealed. Flags: `shape`, `undo` (hash of the take-back secret), `justUs`, `together`. Tells the asker. |
| `POST /api/asks/public/:token/decline` | no | They would rather not answer. The link still works. |
| `POST /api/asks/public/:token/take-back` | no | Body `{ undo }`, the secret held by the phone that answered. Deletes the answer and its replies. |
| `GET /api/asks/public/:token/audio`, `/audio/question`, `/audio/reply/:id` | no | A sealed recording, whole. |
| `POST /api/asks/public/:token/replies` | no | Body `{ name, body }`, both sealed, or a sealed recording with `?type=&name=&shape=`. `from=asker` stops the asker being told about their own reply. Only after the ask is answered. Max 50 per ask. |

## Data

Migrations `0077`, `0079`, `0080` and `0081`: tables `asks`, `ask_replies` and
`ask_backups`. Audio lives in R2 under `asks/<ask id>/`, each answer under a name of its own. All of it is ciphertext.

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
- The asker's list opens on the device that made the ask. Another device opens
  it with the recovery code, or one ask at a time when the signed-in asker
  taps their own link.
- Apps from before voice replies cannot open an ask that holds one, so the public
  read leaves those out unless it is asked with `?v=2`.
- Keys, people and marks are stored per member, so two people sharing a computer
  do not hold each other's.
- The recovery code is made on the device and locks a copy of the keys and the
  member's private marks. We hold the locked copy and never the code. Without
  the code, the link and the device, nobody can recover the content.
- Anyone given the whole link can open the ask. Sharing the link is sharing
  the key.

## Voice

A recording becomes 64 loudness levels on the device that made it. They bend
nine rings, as a voice would bend still water (`frontend/src/lib/voiceShape.ts`).
The levels are sealed like every other field. The same geometry is in the
iPhone and Android apps and is pinned by `worker/src/__tests__/voiceShape.test.ts`.
The shape describes one recording. It does not identify a person. Nothing ever
imitates a voice, and nothing plays without a tap.

Questions come from `cloudflare/shared/questions.json`, chosen by who the
person is to the asker. The app guesses that only from a word that means one
thing ("Mom", "Opa") and otherwise asks.

## Care

- The person answering can decline without a reason, ask for the answer to stay
  between the two of them, or take it back from the phone they used. The asker
  can always remove it. `justUs` answers cannot be shared from the app and are
  left out of the book and of "everyone together". It is a request the apps
  honour, not a lock.
- A person marked as having died is never waited for or suggested, opens
  behind a quiet first screen, and plays only when chosen. The mark stays on
  the member's devices.
- A next question is offered only after replying, or on a later visit.
- We never contact the person who was asked. A saved reply reaches them only
  if the asker sends it, and the page says so.
- Unsent recordings are kept, sealed, on the phone every five seconds.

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

Home suggests one person and one question, on the member's own device
(`thisWeek` and `freshQuestion` in `lib/questions.ts`, mirrored in both apps).
It stays quiet for six days after any question. Then it picks whoever answered
and has waited longest, and offers the follow-up to their last question or one
they have not been asked. It never picks someone at rest, someone still being
waited for, or someone whose last answer was marked hard to hear.

No mail or server notice carries it. The server cannot know who has died. The
apps also keep one local reminder, two days after an answer is first heard.
The `ask_nudges` table is no longer used.

## Push first, mail as fallback

The notice to the asker that someone answered goes as a push
notification when the member has a registered device, and as mail only when
they have none. A push opens the app on the device that holds the key; a mail
often opens somewhere that cannot read the answer. "Sent" means queued for a
device, not confirmed delivered. The answering relative is never notified by
either: the asker's own message carries the link.

## The book

`/ask/book` lays out every answered question the device can open as a book:
typed answers as prose, spoken answers as their voice shape and a QR code that opens the recording,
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
- An asker's keys reach a second device only by the recovery code or the link.
- The relative's page is in English only. Its words are in one table
  (`frontend/src/voice/answerWords.ts`); each language needs a native speaker.
- Replies cannot be moderated by the server.
- Anyone holding the link before it is answered can answer it.

## Next, in order

1. Test on real phones, then with thirty real families. No design argument
   replaces this.
2. The relative's page in the languages those families read.
3. One printed keepsake, offered once a real answer exists.

## Measure

Each ask records the first time each step happens: the link was sent on
(`shared_at`), the relative opened it (`opened_at`), began to record
(`started_at`), answered (`answered_at`), and someone played the answer
(`heard_at`). The website and both apps report the steps through
`POST /api/asks/public/:token/step`, which accepts only those step names and
keeps no content. Book prints are counted by the visit counter under
`/ask/book/print`. The admin ask-loop numbers and the daily scoreboard mail show
the funnel, beside asks created, answered within seven days, replies, a second
ask within fourteen days, and signups arriving from `/q/*`.

Not yet counted: a reply reaching the relative, the weekly suggestion being
shown or taken, and which platform a step came from. A typed answer sets no
`started_at`, and a relative replaying their own answer counts as heard.
