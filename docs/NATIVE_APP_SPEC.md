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
| `GET /threads/starter-prompts?audience=parent` | | `{prompts:[{id, prompt_text}]}` (no auth) |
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
