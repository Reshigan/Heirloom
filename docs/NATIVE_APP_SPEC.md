# Native apps — build spec (v1)

Heirloom's iOS and Android apps are native: SwiftUI in `native/ios`, Kotlin
with Jetpack Compose in `native/android`. They replace the Capacitor shells in
`cloudflare/frontend/ios` and `cloudflare/frontend/android`, and keep their
identity: bundle id and application id `blue.heirloom.app`.

## Scope of v1

The asker's side of the Ask loop (`docs/ASK_LOOP_SPEC.md`), and nothing else:

1. Sign in, sign up, sign out.
2. Ask: who, the question, starter questions to pick from.
3. Share the link through the system share sheet (and WhatsApp directly).
4. My questions: decrypted list, waiting or answered, reply count.
5. An answer: the question, the typed answer or the recording (decrypted and
   played in the app), replies, and a field to reply.
6. Remove a question (two taps, inline).

The relative who answers never installs anything: their link opens the web
page at `https://heirloom.blue/q/<token>#<key>`. Recording an answer in the
app, the book, push notifications and the rest of the platform (the Deep,
letters, family) come after v1.

## API

Base `https://api.heirloom.blue/api`. JSON. Authenticated calls send
`Authorization: Bearer <token>`.

| Call | Body | Returns |
|---|---|---|
| `POST /auth/login` | `{email, password}` | `{user:{id,email,firstName,lastName}, token, refreshToken}` or `{requiresTwoFactor:true, tempToken}` |
| `POST /auth/verify-2fa` | `{tempToken, code}` | as login |
| `POST /auth/register` | `{email, password, firstName, lastName, acceptedTerms:true, source:"ios"\|"android"}` | as login |
| `POST /auth/refresh` | `{refreshToken}` | `{token, refreshToken}` (the old refresh token dies) |
| `POST /auth/logout` | none | |
| `GET /threads/starter-prompts?audience=parent` | | `{prompts:[{id, prompt_text}]}` (Bearer) |
| `POST /asks` | `{question, toName}` both sealed | `{ask:{id, token}}` |
| `GET /asks` | | `{asks:[{id, token, question, toName, answeredAt, createdAt, replies}]}` sealed |
| `DELETE /asks/:id` | | |
| `GET /asks/public/:token` | | `{question, toName, fromName, answeredAt, answerText, hasAudio, audioType, replies:[{name, body, createdAt}]}` sealed except `fromName` |
| `GET /asks/public/:token/audio` | | the sealed recording, `application/octet-stream` |
| `POST /asks/public/:token/replies` | `{name, body}` both sealed | |

Errors are `{error: string}` with a 4xx or 5xx status. On 401 from an
authenticated call, refresh once and retry; if that fails, sign out.

Plaintext limits, enforced before sealing: question 300 characters, name 60,
reply 500.

## Encryption (must match `cloudflare/frontend/src/lib/askCrypto.ts` exactly)

- One AES-256-GCM key per ask: 32 random bytes, made on the device.
- Key as text: base64url without padding, 43 characters, `^[A-Za-z0-9_-]{43}$`.
- Sealed bytes: 12 random iv bytes, then ciphertext, then the 16-byte tag.
  (CryptoKit's `AES.GCM.SealedBox.combined` and Java's `AES/GCM/NoPadding`
  output with the iv prepended are both this layout.)
- Sealed text: `e2e:v1:` + standard base64 (with padding) of the sealed bytes
  of the UTF-8 text.
- The link: `https://heirloom.blue/q/<token>#<key>`.

Test vector, sealed with the same algorithm in Node. Each app must open it in a unit test:

- key: `AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8`
- sealed: see `native/test-vector.json`
- plaintext: `What was the house you grew up in like?`

## Keys and tokens on the device

- Ask keys: a map of ask id to key, in the Keychain (iOS) or
  EncryptedSharedPreferences / Keystore-backed storage (Android). Never in
  plain preferences, never logged, never sent anywhere.
- Session token and refresh token: same store.
- An ask whose key is not on the device shows as locked: "Asked on another
  device. Open it there."

## Look

The Deep (`CLAUDE.md`, `ART_DIRECTION.md`): ground `#070d14`, text bone
`#f2e6d0`, dim text bone at 72%, hairline rule bone at 11%, one accent warm
`#e0a062`. Dark only. Serif type throughout (system serif in v1), monospace
uppercase letterspaced for small labels. No icons, no emoji, no spinners (a
thin progress line), no toasts (inline status), square corners, generous
space. Text at least 17pt/sp for reading, controls at least 48 high: the
people using this include grandparents.

Copy matches the web pages `Ask.tsx` and `AskAnswer.tsx`.

## Foldables and tablets

Content column capped at about 600 wide and centred; nothing assumes a fixed
width; state survives rotation, fold and unfold.

## Polish (v2.1): one look, one way of moving

Both apps follow this section. Nothing here adds an icon, an emoji, a spinner
or a toast.

### Type
The brand faces ship inside the apps (`native/fonts`, all SIL OFL):
- **Fraunces** (variable weight): headings and the relative's name.
- **Source Serif 4** (regular and italic; no bold face ships, so emphasis uses colour or Fraunces): everything read.
- **JetBrains Mono**: small upper-case labels, times, the link.

### Motion: three movements, nothing else
| Name | Used for | What it does |
|---|---|---|
| rise | content entering a screen | fades in while moving up 12 points, 420 ms, ease-out (0.16, 1, 0.3, 1); items in a group follow each other 70 ms apart |
| press | any button under a finger | scales to 0.97 and back, 120 ms |
| swap | one state replacing another in place | cross-fade, 240 ms |

With the system's reduce-motion setting on: no movement and no stagger, fades only.

### The answer arrives
Opening an answer is the moment the product exists for. In order:
1. The relative's name, large, in Fraunces, rises alone.
2. Under it, small mono label: `ANSWERED` and the date.
3. The question, quieter.
4. The answer: typed text rises; a spoken answer shows the voice line (below).
5. One soft haptic when the answer is ready to hear or read.

### The voice line
A spoken answer is drawn as a row of thin vertical bars from the real sound,
never a fake pattern. Played part warm, the rest bone at 30%. Dragging along
it moves the playback position. Elapsed and total time in mono beneath. One
large Play / Pause button. A light haptic on play and on pause. iOS draws the
bars as the recording plays (levels from the player); Android may measure the
whole recording first.

### After asking
Above the share buttons, a bordered card headed `WHAT {NAME} WILL SEE` shows
the relative's view: "{first name} has a question for you.", the question in
Fraunces, and the line "Tap the link and just talk. No account, nothing to
install."

### Nothing asked yet
Instead of one grey sentence, three numbered lines (mono numerals 1 2 3):
"Ask one question.", "They tap the link and talk.", "Their voice is kept for
your family, encrypted." (The iOS app no longer shows these lines: see "The
question comes first" at the end.)

### Buttons
A disabled primary button is an outline with dim bone text, not a dimmed fill:
its label must stay readable.

### Wide screens
At 840 points or wider (tablets, unfolded foldables) the home screen is two
columns: asking on the left, "Your questions" on the right, each at most 560
wide. Narrower, one column as before.

## Written down (v2.2): the words of a spoken answer

- `PUT /asks/:id/transcript` (Bearer), JSON `{"text": sealed}` or `{"text": null}` to clear. The text is sealed with the ask's key; at most 6000 UTF-16 units. 404 when the ask is not the caller's, 409 when the answer was not spoken.
- `GET /asks` rows carry `hasAudio` and `transcript` (sealed or null). `GET /asks/public/:token` carries `transcript`.
- The words are made on the member's phone with the platform's on-device recogniser only. The recording is never sent to a speech service. When the phone cannot do it, the member types the words by hand in the same field.
- Answer screen: under the voice line, "Write it down" with the line "Done on this phone. The recording is not sent anywhere."; then an editable field with "Keep these words" and "Not now"; kept words show under the label `WRITTEN DOWN ON THIS PHONE` with "Correct the words".
- The book prints the words and keeps the code beside them.

## The answer arrives (v2.3): one tap to hear a voice

This replaces the earlier wording where it differs.

- **Home.** An answered question nobody has heard yet leads the screen, above the form: "{name} answered" in the display face, the question, and one filled "Listen". The accent colour marks unheard things only. The heard set is kept on the device; an install's first list load counts existing answers as heard. One starter question shows at a time, with "Use this question" and "Another". "Sign out" and "Delete my account" sit in a foot row at the very bottom.
- **Rows.** "Sent {today|yesterday|date}. Waiting for {name}." "Send again" appears only when the question is three or more days old and unanswered.
- **Share card.** Headline "Ready for {name}", the card, then "Send on WhatsApp" (or "Send the link" when WhatsApp is not installed), a quiet "Copy the link", and "We will tell you here when {name} answers." The raw link is not shown.
- **Answer.** The name at 64 (96 at widths of 840 and more), `ANSWERED {date}`, the question, the voice line drawn from the real recording before it plays, and one "Listen". When playback stops, after 1.4 s: "Say something back", "Let the family hear this" (the share sheet with "Listen to {name}: {question}" and the link), and "Ask {name} another question" (back to the form with the name filled in). A typed answer says "Read" and "Let the family read this".
- **Written down.** Beside "Write it down" there is "Type the words myself".
- **Reminder.** Two days after an answer is first heard, one local notice composed on the device: "Ask {name} another question?". It is cancelled if the member asks that person again first. Permission is never requested for it. ponytail: Android 13 and later show nothing until the app holds the notification permission, which arrives with push.
- **Chrome.** No system navigation bar: a text "Back" inside the page, with swipe-back kept.
- **Delete account.** The list of what is deleted, then "Delete my account and everything in it", then "Yes, delete it all for good"; "Keep my account" is the accent action.
- **Book.** A cover (title, names, count) before the pages; the action is "Print the book"; the note reads "Scan a code to hear the voice. Keep the book in the family."
- **Sign in.** Headline "Ask someone you love a question." on both platforms; fields are underlines; quiet links are dim bone.

## Voice first (v3.0)

This replaces the earlier wording where it differs. The web pages are the
reference: `Ask.tsx`, `Voices.tsx`, `Keep.tsx`, `AskAnswer.tsx` and `src/voice/`.

- **Asking.** A question can be said aloud as well as written. `PUT /asks/:id/question?type=&shape=` (Bearer) carries the sealed recording. It cannot change once there is an answer.
- **The shape.** 64 levels as sealed hex, drawn as nine rings. The same drawing shows while recording, on the home screen, while playing and in the book. It replaces the voice line. Dragging through a recording is gone.
- **Replying.** `POST /asks/public/:token/replies?type=&name=&shape=` with sealed bytes. The reply then has a null `body`. Read an ask with `?v=2`, or voice replies are left out. One reply that cannot be opened is skipped, never fatal.
- **Heard.** Only the real end of a recording marks an answer as heard. A pause or a failed download does not.
- **People.** Questions are grouped by person. Someone marked as having died is kept, never announced, and never offered a reply or another question.
- **Recovery code.** `GET /asks/backup` returns `{blob, version}`. `PUT` sends `{blob, version}` with the version last read, and gets 409 if another device saved since: read, merge, try once more. The code is kept on the device before the save. A code that no longer opens the copy is forgotten, unless it is a new one still waiting to replace the old.
- **Per member.** Keys, people and marks belong to the signed-in member. Only marks for that member's own questions travel in the backup.
- **Questions** come from `cloudflare/shared/questions.json`, built into both apps.
- **Not in the apps:** answering a question (the relative always uses the web page), and the single file with everything.

### The water

Both apps draw the website's water behind every screen (`Water.swift`,
`Water.kt`, from `loom/water/fragmentShader.ts`): one pixel per point, 30 frames
a second, and one still frame when motion is reduced or the battery is low. A
veil keeps text readable. Blue-green is the setting; amber is only for a voice
and the one main button. On Android the water is a plain view under the Compose
one. Inside Compose it hid part of the page from screen readers.

The water is the member's own (`memoryWater.ts`, `MemoryWater.swift`,
`MemoryWater.kt`, pinned to the same numbers by a test in each):

- The first question they asked sets the pattern underneath.
- Each answer is one current. Its place and turn come from its link.
- Its colour belongs to the person who spoke.
- It brightens and dims with the loudness of that recording, over 40 seconds.
- The newest eight are drawn one by one. Older ones only deepen the colour.

People are shown what it is, and not only told:

- An answer nobody has heard flows in slowly, and home says whose voice joined.
- While an answer plays, its current brightens and turns with the voice.
- Each person's colour is a thin thread beside their name.
- The book opens with the water as it is that day, kept still.
- The website's front page shows an invented family's water filling, one answer at a time.

With no answers it is plain sea. It is worked out on the device from what the
device can already open, so the server learns nothing.

## Notices (v2.2)

- **iOS:** APNs, as before. Free with the developer membership.
- **Android:** a background check on the phone, no push service. Title "{name} answered", text "Tap to listen.", once per answer; the name is opened on the phone. Permission is asked for when the share card first appears. The check runs only while a question is waiting and stops at sign-out.
- **Browser:** Web Push. "Notify me when {name} answers" under the share card, where the browser supports it (on iPhone only once the site is on the home screen).
- **Mail** goes to everyone without a registered app device, whether or not a browser notice was sent.

## The question comes first (v3.1, iOS)

This replaces the earlier wording about the sign-in screen where it differs.

A person who is not signed in sees the question before anything about an
account. The first screen has the heading "Ask someone you love one question."
and under it the line "They tap a link and talk. They need no app and no
account." Below are the same two fields the ask form uses, "Who would you like
to ask?" and "Your question", with the same starter questions while the question
is empty. The one filled button reads "Ask this question" and stays an outline
until both fields hold something. A quiet link at the foot reads "I already have
an account". The three numbered lines are gone from this screen.

"Ask this question" opens the account screen. It shows the question back in
quotation marks, then the heading "Now somewhere for the answer to come back
to.", then the first name, last name, email, password and terms switch, with
the same checks as before. The filled button reads "Keep my question and go
on". A quiet "Back" returns to the question with the name and the words still
there. Once the account exists the member is signed in and lands on the ask
form with the name and the question already filled in, so the next step is "Get
the link". Until then the name and the question are held in memory on the phone
only; they are not stored and not sent. They are sealed, as every question is,
when the ask is made.

"I already have an account" opens a screen with fields only: the heading
"Welcome back.", email, password, "Sign in", "I forgot my password", and a quiet
"I am new here" that returns to the question. The authenticator code step, when
an account has one, follows on the same screen. Email is marked as a username
and the password as a password or a new password, so the phone's own password
filling works on both screens.

On launch the app shows only the water until it knows whether a session is
stored. A member who is signed in never sees the signed-out screens, not even
for a moment. Opening the app from a reminder still lands on the ask form with
the name filled in.

The static launch screen is the ground colour with the Drop mark in its centre,
96 points across, drawn from the same paths as the website's large mark. It does
not move.
