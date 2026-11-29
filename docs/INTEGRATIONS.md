# Integrations

Settings → Integrations. Four opt-in connections, all executed in Main. No
credential or token reaches the renderer; secrets are encrypted with async
`safeStorage` and stored in the workspace settings. A cloud call shows the
**Cloud egress · active** badge while it runs.

Nothing is sent automatically. Every action is a button you press, and meeting
notes are persisted locally before an external action starts.

## Mail (SMTP)

Send a meeting's notes by email.

- Host, port, from address and optional default recipient.
- Password or app password → stored in the OS keychain.
- **Port 465 with implicit TLS is supported and enforced.** Other ports are
  rejected in validation before any connection — STARTTLS is deliberately not
  implemented rather than silently downgrading.
- The **Enabled** checkbox must be on before an action will run.
- Cloud endpoints are blocked while **Local-only mode** is on in Settings.
- Action: Meetings → select a meeting → **Send by mail**.

## Chat webhook

Post a meeting's notes to a Slack-compatible incoming webhook.

- A `https://` URL for cloud services, or `http://` only for loopback
  (`127.0.0.1` / `localhost`).
- Action: Meetings → **Post to chat**.

## GitHub

Create a GitHub issue from a meeting's notes.

- Base URL (`https://github.com` or a GitHub Enterprise URL), owner, repository.
- A personal access token → OS keychain. The token is sent only as a bearer
  header to the configured base URL.
- Action: Meetings → **Create GitHub issue**. The resulting URL is shown; the
  issue is not edited again automatically.

## Meeting transcription — both paths

1. **Whisper Flow dictation (no network):** dictate in Whisper Flow (or any
   dictation tool), paste the text into the *Dictation text* box in Meetings,
   then press **Add dictation**. It is appended to the notes.
2. **Local speech-to-text:** configure an OpenAI-compatible
   `/audio/transcriptions` endpoint, e.g. a local Whisper server at
   `http://127.0.0.1:9000/v1` with model `whisper-1`. Enter an absolute path to
   an audio file and press **Transcribe**. Main reads the file and posts a
   multipart request; cloud endpoints must use https and require opt-in. An
   optional API key can be stored in the keychain via **Save key**.

## Boundaries

- No email delivery is triggered by pairing, approvals or digests. Mail is only
  used by the explicit Send button.
- No hosted accounts, SSO, discovery or telemetry. Integrations are endpoints
  you configure yourself.
- The audio file path is read by Main under the local-OS-user trust boundary,
  the same boundary used for workspace folders.
- Integrations do not change the approval model: they cannot approve a write or
  make an agent autonomous.

## Verification

`apps/desktop/src/main/integrations.test.ts` covers validation, RFC822/chat/
GitHub payloads and the three HTTP executors with fake `fetch`. UI hooks are
covered in `integrations-ui.test.ts` and `meeting-notes.test.ts`.
