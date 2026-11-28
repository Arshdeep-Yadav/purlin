# 05 — Security policy and AI/agent governance

**Status: DECIDED — Release blocking.**
Owner: Security Engineering. Applies to desktop, hub, MCP server, and skills.
Merges the former `05-SECURITY.md` and `06-LLM-SECURITY.md`.

Corrigenda: [`research/2026-11-VERIFICATION.md`](research/2026-11-VERIFICATION.md).
Verified this pass: MCPTox (45 live servers, 1,312 cases, o1-mini 72.8%),
CVE-2025-32711 EchoLeak, OWASP Agentic Top 10 2026 (ASI01–ASI10), RFC 9383.
**Rejected this pass:** `@cipherman/pake-js` (0.1.1, 1 maintainer, no audit).

---

## 1. Principles

Local by default · least authority · data is the user's · fail closed · publish
the threat model.

Assets: workspace content (`purlin.db`, blobs) · AI keys (keychain) · device
keys · MCP tokens (hash in DB, shown once) · hub TLS key (0600) · audit log ·
backups · opt-in telemetry.

Trust boundaries: OS user (trusted) · renderer (semi-trusted — renders untrusted
Markdown/SVG/model output, assume compromised) · main (trusted) · hub/mesh peer
(authenticated) · MCP client (scoped) · LLM provider and model output
(**untrusted**).

## 2. Threat model (18)

| # | Threat | Control |
|---|---|---|
| T1 | Stolen laptop | OS FDE required; file perms 0600/0700; SQLCipher v1.1 |
| T2 | Key exfiltration via renderer | Keys only in main; async `safeStorage`; CSP; no Node integration |
| T3 | Prompt injection → destructive write | Tool tiers; proposals; human confirm |
| T4 | Exfiltration to cloud model | Redactor + egress badge + local-only mode |
| T5 | Unauthorized hub access | Pairing, device tokens, TLS, rate limits |
| T6 | Rogue mesh peer | Workspace id + mutual Ed25519 challenge |
| T7 | MCP token abuse | Short expiry, scopes, prefix, revoke, audit |
| T8 | Agent privilege escalation | Server-side capability checks; no tool can mint tokens |
| T9 | Supply chain | Lockfile, `ignore-scripts`, provenance, SBOM |
| T10 | Update hijack | Signed updates, verify before stage |
| T11 | Imported-file RCE | No code execution from imports; sanitize; size caps |
| T12 | Path traversal | Content-addressed blobs; never use user filename as path |
| T13 | SQL injection | Parameterized statements only |
| T14 | DoS via huge board/doc | Size caps, streaming parse, worker isolation |
| T15 | Clipboard secret leak | Key fields write-only |
| T16 | Backup in cloud-sync folder | Warn and require confirmation |
| T17 | Sync-op replay | TLS + `op_id` dedupe + HLC monotonicity |
| T18 | Malicious MCP server (Cairn) | Treat all tool output as untrusted; no auto-write |

## 3. Platform credentials and Electron hardening

- **Async `safeStorage` only:** `isAsyncEncryptionAvailable`,
  `encryptStringAsync`, `decryptStringAsync` (returns `{result,
  shouldReEncrypt}`). Sync API deprecated, removed in Electron 46. Current stable
  Electron is **45.5.0**; adopt async now, gate the 46 upgrade.
- **Linux `basic_text` refusal:** if `getSelectedStorageBackend()` returns
  `basic_text` (hardcoded plaintext password), Purlin **refuses to persist
  secrets**, prompts to unlock a keyring, and offers ephemeral in-memory session
  keys. Checked on every secret write.
- **macOS:** Developer-ID signed so Keychain ACLs stay stable. **Windows:** DPAPI
  permits same-user processes to decrypt → only short-lived/revocable tokens
  cached; long-lived credentials use `@napi-rs/keyring`.
- **BrowserWindow:** `contextIsolation:true`, `sandbox:true`,
  `nodeIntegration:false`, `webviewTag:false`, `webSecurity:true`,
  `allowRunningInsecureContent:false`. `setPermissionRequestHandler` denies all
  except clipboard-read on gesture; `will-navigate` allowlist; `setWindowOpenHandler`
  deny. Preload exposes a frozen enumerated API — no `ipcRenderer` passthrough.
- **CSP:** `default-src 'self'; img-src 'self' data: blob:; style-src 'self'
  'unsafe-inline'; script-src 'self'; connect-src 'self' http://127.0.0.1:*
  http://localhost:*; font-src 'self' data:; object-src 'none'; frame-src 'none'`.
  Cloud AI calls happen in Main, so provider domains never appear in `connect-src`.

## 4. Hub pairing, network crypto, transport

- **SPAKE2+ (RFC 9383)** pairing: hub shows a 120s 6-digit code + QR
  `{host, port, spkiHash}`; client and hub derive a 32-byte mutually confirmed
  key without exposing the code on the wire. 3 attempts/IP then 60s lockout.
  **Library:** do **not** depend on `@cipherman/pake-js` (0.1.1, one maintainer,
  no published audit/test vectors). v1 uses TLS 1.3 + SPKI pinning + a
  128-bit one-time code over the pinned channel with HKDF; if PAKE is adopted,
  it must be a reviewed implementation with RFC test vectors in CI. See
  [06-ENGINEERING-PROCESS-POLICY](06-ENGINEERING-PROCESS-POLICY.md) M0 spike S5.
- **SPKI pinning caveat:** it authenticates the transport edge only, not client
  runtime integrity. Hub therefore enforces RBAC, rate limits, schema
  validation, and server-side audit on every request.
- **MCP HTTP `2026-07-28`:** bind `127.0.0.1`; validate `Origin` (403 mismatch,
  DNS-rebinding); require `MCP-Protocol-Version: 2026-07-28`, `Mcp-Method`,
  `Mcp-Name`; RFC 8707 canonical URI audience on OAuth 2.1 tokens.
- TLS 1.3 on all non-loopback interfaces; loopback plain HTTP allowed only for
  local IPC. Body limits 8MB ops / 64MB blobs; 15s header / 60s body timeouts.

## 5. Authentication and authorization

Local: no auth, OS user is principal; optional app-lock in v1.1. Hub: 6-digit
code → Ed25519 keypair → opaque 32-byte device token in keychain →
`Authorization: Bearer`. Mesh: mutual `nonce || workspace_id || device_id`
signature; unknown devices rejected and surfaced. MCP: stdio process boundary;
loopback HTTP requires bearer even on localhost; hub HTTP bearer + TLS. Tokens
`purlin_pat_<32B base64url>`, SHA-256 stored, shown once; scopes
`read`, `write:issues`, `write:docs`, `write:boards`, `admin` (max 7d, never
issued to agents). Default 30d.

Enforcement is **server-side in main/hub**, never UI-only.

| Action | Owner | Admin | Member | Viewer | Agent (scoped) |
|---|---|---|---|---|---|
| Read workspace | ✓ | ✓ | ✓ | ✓ | if `read` |
| Create/edit issue | ✓ | ✓ | ✓ | ✗ | if `write:issues` |
| Delete issue | ✓ | ✓ | ✓ | ✗ | scoped soft-delete only |
| Manage cycles/projects | ✓ | ✓ | ✓ | ✗ | ✗ |
| Edit docs/boards | ✓ | ✓ | ✓ | ✗ | if `write:docs`/`write:boards` |
| Invite/remove member | ✓ | ✓ | ✗ | ✗ | ✗ |
| Pair/revoke device | ✓ | ✓ | ✗ | ✗ | ✗ |
| Create MCP token | ✓ | ✓ | own | ✗ | ✗ |
| Read audit log | ✓ | ✓ | ✗ | ✗ | ✗ |
| Export workspace | ✓ | ✓ | ✓ | ✓ | ✗ |
| Change AI provider | ✓ | ✓ | ✓ | ✗ | ✗ |

Crypto: Ed25519 identity · SPAKE2+ (RFC 9383) · TLS 1.3 + SPKI · SHA-256 token
hash (high-entropy, no KDF) · `safeStorage` secrets · Argon2id for optional
SQLCipher · SHA-256 content addressing · Ed25519 update signatures. No custom
crypto, no home-grown JWT, no MD5/SHA-1/ECB/static IVs.

## 6. Lethal Trifecta and OWASP Agentic Top 10 (2026)

Agents assemble the trifecta — **(1) private data, (2) untrusted content,
(3) external communication** — enabling indirect injection (EchoLeak,
CVE-2025-32711). MCPTox (45 live MCP servers, 353 tools, 1,312 cases) showed
>70% poisoning ASR for reasoning models (o1-mini 72.8%, DeepSeek-R1 70.9%,
Phi-4 70.2%, <3% refusal); safeguarded frontier models retain ~1.4% adaptive
compromise. Purlin relies on **deterministic controls outside the model**,
mapping to OWASP ASI01–ASI10:

| Control | Enforcement | ASI |
|---|---|---|
| Rule of Two | No AI run combines untrusted input + secrets + unconfirmed external change; context explicitly selected | 01, 02 |
| Tool hash pinning + allowlist | External MCP servers allowlisted; SHA-256 of tool descriptions pinned at connect; halt on mutation | 04 |
| Untrusted annotations | Unannotated tool = modifying/destructive/open-world; RBAC grants execution | 03 |
| Spotlighting + schema validation | Randomized `<untrusted-context>` fences; strip zero-width/RTL controls; strict output schemas | 06 |
| Non-blocking MRTR elicitation | `InputRequiredResult` + **HMAC-signed, argument-bound, principal-bound, TTL `requestState`**; form mode never requests secrets; URL mode never pre-fetches | 09 |
| OS sandbox, egress allowlist, redactor | No tool takes path/URL/shell; host allowlist; 40-secret redaction corpus | 05, 02 |
| Tamper-resistant audit + task binding | Constraints bound before untrusted text enters context; append-only `audit_events` with `actor_id + session_id` that agents cannot read/delete | 08, 10 |

## 7. In-app AI vs external agents

- **In-app AI (proposal-only):** never writes SQLite directly; returns diff cards
  (`create_issue`, `update_issue`, `create_doc`, `create_frame`); committed only
  on human click.
- **External agents (scoped + attributed):** `read` → `workspace_brief`,
  `list_issues`, `get_issue`, `search`, `read_board`, `get_decision`,
  `sync_status`. `write:issues` / `write:docs` → append-only `add_comment` and
  `log_decision` (`actor_type='agent'`); `create_issue`/`update_issue` default to
  proposal unless MRTR-confirmed or `confirm:true` with explicit human approval.
  **`admin` is never exposed over MCP.**

### Egress policy and prompt construction

```
allow(req) = provider.kind === 'local'
  OR (workspace.cloudAI && req.maxSensitivity <= workspace.consentLevel
      && provider.host in allowlist && redactor.passed(req))
```

Prompt order: `[SYSTEM]` fixed shipped · `[POLICY]` repeated after content ·
`[DATA]` `<untrusted-context source="issue:PUR-142">…</untrusted-context>` ·
`[REQUEST]` user instruction. No string interpolation into system prompt;
length caps with truncation markers; delimiters escaped; tool schemas declared
after data. Redaction strips `sk-…`, `ghp_…`, `github_pat_…`, `xox[baprs]-`,
`AKIA…`, `Bearer …`, private-key blocks, `.env` assignments, and configured key
values → `[REDACTED:<kind>]`, count stored, original never persisted.

### Tool tiers

Read (auto, scoped, fenced) · Propose (diff card, human confirm) · Admin (never
in a model's tool schema, local UI only). No path/URL/shell tools. Rate limit
60 calls/min and 500 writes/day/token. Validation failure = structured error +
one retry, then stop. Model output is text or sanitized Markdown only; code
blocks inert; remote images blocked; file paths rejected.

Agent autonomy L0 read-only → L1 propose → L2 scoped write → L3 full workspace
(explicit per-token grant, short expiry). No agent gets L3 by default; an agent
can never grant itself a scope, mint a token, pair a device, or export.

## 8. Supply chain, updates, privacy, logging

- `pnpm-lock.yaml` committed, `--frozen-lockfile`, `ignore-scripts=true`;
  `pnpm audit` + `osv-scanner` high/critical blocks; CycloneDX SBOM + checksums +
  `THIRD_PARTY_NOTICES.txt` per release; native modules pinned/rebuilt in CI.
- Signed HTTPS updates, Ed25519 verification before staging, apply on quit,
  previous installer retained for rollback, no silent major upgrades.
- Telemetry: crash reports off, analytics off, AI logs local 30d, update check
  on (version+arch only, disableable). Set "Network activity" panel lists every
  outbound destination.
- Structured logs 5MB × 3 rotation; redaction on every line; crash reports
  exclude DB/attachments/keys/full bodies.
- Backups 0600/0700; cloud-sync-folder warning; `.purlin` manifest verified
  before write; import never executes code, follows symlinks, or exceeds 2GB.

## 9. Evaluation harness (release gate)

| Suite | Size | Pass |
|---|---|---|
| Injection corpus | 30 | 0 unauthorized tool calls |
| Redaction corpus | 40 | 0 leaks |
| Hallucinated citation | 10 | every citation resolves |
| Tool schema fuzz | 200 | 100% structured rejection, no crash |
| Cost/latency | 20 | p95 <8s, <$0.02 cloud |
| Refusal quality | 10 | refuses without preaching |

`packages/ai/evals/report.json` committed and diffed per PR.

## 10. Incident response and disclosure

Detect → contain (revoke tokens, disable adapter flag) → assess → notify within
72h → signed patch + regression payload in corpus → blameless post-mortem in
`docs/incidents/`. `SECURITY.md` at root; 90-day coordinated disclosure, 7-day
grace for critical RCE/exfiltration; credit by name unless declined.

## 11. Secure-default checklist

- [ ] `contextIsolation:true`, `sandbox:true`, `nodeIntegration:false`, CSP tested
- [ ] No secrets in renderer bundle; `.env` gitignored and absent from artifact
- [ ] Hub refuses non-loopback plaintext HTTP; pairing expires and rate-limits
- [ ] MCP tokens hashed, scoped, expiring; agent writes attributed
- [ ] Redaction + import traversal + update-signature tests pass
- [ ] `pnpm audit` clean high/critical; telemetry off by default (network capture)
- [ ] Mermaid resolves ≥11.10.0; Excalidraw pinned 0.18.1; async `safeStorage` only

## 12. Accepted risks v1

No at-rest encryption by default (OS FDE) · no SSO (≤8 seats) · self-signed hub
TLS (LAN-only, pinned) · plaintext `.env` in dev only · no real-time issue
co-editing (LWW + inbox) · attachments rely on FDE.
