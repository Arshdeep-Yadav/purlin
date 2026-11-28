# 2026 standards verification

**Checked:** 2026-11-26
**Method:** primary sources only (spec pages, vendor API reference, registry
metadata, license text, CVE records). Registry facts were read from
`registry.npmjs.org` at check time.
**Scope:** the 2026 claims in the Purlin planning package that can change an
architecture, security, or licensing decision.

---

## Corrections at a glance

| # | Claim in the package | Verdict | Correction |
|---|---|---|---|
| 1 | MCP `2026-07-28` is the target revision | **CONFIRMED** | Correct. It is a stateless-core revision; sessions and `initialize` are gone. |
| 2 | Use `@modelcontextprotocol/sdk` | **PARTLY** | That is the **v1** package. v2 splits into `@modelcontextprotocol/server` and `@modelcontextprotocol/client`. |
| 3 | Electron 46 removes sync `safeStorage` | **PARTLY** | Removal is real and scheduled for 46, but **46 is not released**. Current stable is **45.5.0**. Adopt async now; gate the upgrade. |
| 4 | Excalidraw `>=0.18.1` provides `exportScene` | **UNSHIPPED** | `exportScene` is in the **Unreleased** changelog, not in 0.18.1. 0.18.1 exports `exportToCanvas` / `exportToBlob` / `exportToSvg`. |
| 5 | Excalidraw package can present frames | **FALSE** | Presentation exists in the Excalidraw+ product/CLI, not in the open-source npm package. The overlay is required. |
| 6 | SPAKE2+ is RFC 9383 | **CONFIRMED** | Correct. The proposed JS library is **not** acceptable for the trust path. |
| 7 | `CVE-2025-54881` affects us | **PARTLY** | Real Mermaid XSS. Excalidraw's declared Mermaid range is already patched; a stale lockfile could still pin a vulnerable version. |
| 8 | Ollama `0.40.17` | **PARTLY** | 0.40.17 existed; **0.40.18** is current (2026-11-24). Pin a floor, not a patch. |
| 9 | `agentskills.io` Agent Skills format | **CONFIRMED** | Spec is real and has hard frontmatter constraints plus progressive-disclosure rules. |
| 10 | OWASP Agentic Top 10 2026 | **CONFIRMED** | Ten risks, ASI01–ASI10, published. |
| 11 | FSL-1.1-Apache-2.0 | **CONFIRMED** | Correct name. SPDX identifier is **`FSL-1.1-ALv2`**, not the long name. |
| 12 | India DPDP timeline | **CONFIRMED** | Rules notified Nov 2025; phased dates 14 Nov 2025 / 14 Nov 2026 / 14 May 2027. |
| 13 | Stack is React 19 + TypeScript 5.9 | **PARTLY** | React **19.3.1**; TypeScript **7.0.2** (Go-native compiler, released 2026-07-08). 5.9 is two majors stale. |
| 14 | SQLite via `better-sqlite3` | **PARTLY** | Still valid, but `node:sqlite` is stable in Node 24, which Electron 45 bundles. This is now a real ADR, not a default. |

---

## 1. MCP `2026-07-28`

**Verdict: CONFIRMED.**

The revision is published as a stable spec at
<https://modelcontextprotocol.io/specification/2026-07-28> and the project blog
announces it as the fifth spec release
(<https://blog.modelcontextprotocol.io/posts/2026-07-28>).

What changed, and what it means for Purlin:

| Change | Source | Impact |
|---|---|---|
| Protocol-level sessions and `Mcp-Session-Id` removed | [Changelog §1](https://modelcontextprotocol.io/specification/2026-07-28/changelog) | The hub must not model MCP connections as stateful sessions. Cross-call state uses explicit server-minted handles passed as tool arguments. |
| `initialize` / `notifications/initialized` handshake removed; version and capabilities travel in `_meta` | Changelog §2 | Server bootstrap is simpler; every request is self-describing. |
| `server/discover` is mandatory | Changelog §3 | Implement it. It is also the backward-compatibility probe on stdio. |
| `subscriptions/listen` replaces GET + `resources/subscribe` | Changelog §4 | One long-lived POST stream for change notifications. |
| `ping`, `logging/setLevel`, `roots/list_changed` removed | Changelog §5 | Remove them from the tool surface and tests. |
| Tasks moved to the `io.modelcontextprotocol/tasks` extension | Changelog §6 | Do not build tasks into the core server. |
| Multi Round-Trip Requests replace server-initiated requests | Changelog §7 | Elicitation and input collection use `resultType: "input_required"` + retry, not server→client calls. |
| Every result carries `resultType` | Changelog §8 | Treat missing as `"complete"` for older peers. |
| SSE resumability and redelivery removed | Changelog §9 | A broken stream loses the in-flight request; re-issue with a new id. |
| Roots, Sampling, Logging deprecated | Changelog §Deprecated | **Do not use MCP Sampling for Purlin's AI.** Call the provider directly. |
| 12-month deprecation window | Changelog §Governance | Safe to support older peers, but do not add new deprecated features. |

### SDK line

The TypeScript SDK README states that `main` is **v2**, implementing
`2026-07-28`, published as:

- `@modelcontextprotocol/server`
- `@modelcontextprotocol/client`
- optional middleware: `@modelcontextprotocol/node`, `/express`, `/fastify`, `/hono`

The old `@modelcontextprotocol/sdk` is the v1 line and receives fixes for **at
least six months after 2026-07-27**
(<https://github.com/modelcontextprotocol/typescript-sdk>).

**Decision impact:** write `packages/mcp` against the v2 packages. Do not copy a
v1 tutorial. The stateless core means the hub can treat each tool call as an
independent authorized request — which is exactly the scoped-token model Purlin
already wanted.

---

## 2. Electron and `safeStorage`

**Verdict: PARTLY — the removal is real, the version is not.**

The API reference says, verbatim:

> The synchronous API (`isEncryptionAvailable`/`encryptString`/`decryptString`)
> is deprecated and will be removed in Electron 46. Use the asynchronous API
> (`isAsyncEncryptionAvailable`/`encryptStringAsync`/`decryptStringAsync`),
> which is non-blocking, supports key rotation, and handles temporary
> unavailability gracefully.
>
> — <https://electronjs.org/docs/latest/api/safe-storage>

The breaking-changes document confirms removal in 46 alongside Chromium's
synchronous OSCrypt backend
(<https://raw.githubusercontent.com/electron/electron/main/docs/breaking-changes.md>).

But the release feed on 2026-11-26 shows:

| Channel | Version | Date |
|---|---|---|
| Latest stable | **45.5.0** | 2026-11-24 |
| Previous stable majors | 44.11.6, 43.8.13, 42.11.18 | 2026-11-24 / 2026-08-24 |
| v46 stable | **none published** | — |

Async semantics that matter:

- `isAsyncEncryptionAvailable(): Promise<boolean>`
- `encryptStringAsync(plainText): Promise<Buffer>`
- `decryptStringAsync(encrypted): Promise<{ result: string; shouldReEncrypt: boolean }>`
- On Linux, `getSelectedStorageBackend() === "basic_text"` means the secret is
  effectively unprotected. The UI must say so.

**Decision impact:** adopt the async API **now**, while on 45.x. Do not write
"Electron 46" into the stack table as the current shell. Add an upgrade gate:
when 46 ships, the only required change is deleting the sync fallback.

---

## 3. Excalidraw: `exportScene`, presentation, and version

**Verdict: UNSHIPPED for `exportScene`; FALSE for built-in presentation.**

Registry facts:

| Fact | Value |
|---|---|
| Latest published | **0.18.1** |
| License | MIT |
| Peer React | `^17.0.2 || ^18.2.0 || ^19.0.0` |
| Exported utilities in `dist/types/excalidraw/index.d.ts` | `exportToCanvas`, `exportToBlob`, `exportToSvg` |
| `exportScene` in 0.18.1 types | **absent** |

The changelog entry is above `## Unreleased`:

> ### Export API: `exportScene` (2026-10-18)
> Breaking. `exportToCanvas`, `exportToBlob` and `exportToSvg` … are replaced by
> a single `exportScene` …
>
> — <https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/CHANGELOG.md>

`master` also contains newer unreleased work (minimap, zoom menu, `ui.disabled`,
2026-11-12). None of it is installable at 0.18.1.

Presentation: the open-source package has no presentation export or presenter
mode. Excalidraw+ documents presentations and a `share-slides` CLI command, but
those are product surfaces, not the npm component
(<https://plus.excalidraw.com/use-cases/presentations>).

**Decision impact:**

1. Pin `@excalidraw/excalidraw@0.18.1` exactly, not `>=0.18.1`. A `>=` range
   will silently cross the breaking `exportScene` rename.
2. Use `exportToBlob` / `exportToSvg` / `exportToCanvas` for thumbnails and
   slide previews.
3. Keep the custom presentation overlay. This is no longer a "nice idea"; it is
   the only option in the pinned version.
4. Add a migration ticket for the eventual 0.19 line: `exportScene` is a
   breaking rename, `exportToCanvas`/`exportToBlob`/`exportToSvg` are removed,
   and `appState.frameRendering` moves into `config.frames`.
5. For per-frame export in 0.18.1, the frame flag is `appState.exportingFrame`
   on the passed `appState`, and `appState.frameRendering` controls frame
   name/outline/clip. Confirm exact names in the pinned `@excalidraw/utils`
   `.d.ts` during implementation; per-frame export is the risky part of the
   thumbnail pipeline, so spike it first.

---

## 4. SPAKE2+ and `@cipherman/pake-js`

**Verdict: RFC CONFIRMED; LIBRARY REJECTED for v1.**

RFC 9383 is real: "SPAKE2+, an Augmented Password-Authenticated Key Exchange
(PAKE) Protocol" (<https://www.rfc-editor.org/rfc/rfc9383.html>). It is the right
primitive for pairing a device to a LAN hub with a short code.

Registry facts for the proposed implementation:

| Fact | Value |
|---|---|
| Package | `@cipherman/pake-js` |
| Latest | **0.1.1** |
| First publish | 2026-04-14 |
| Last publish | 2026-04-15 |
| Maintainers | 1 |
| License | MIT |

A single-maintainer, two-day-old 0.1.x package in the authentication path is a
supply-chain and correctness risk that no amount of "it implements the RFC"
offsets. PAKE implementations fail in subtle ways (scalar clamping, point
validation, transcript binding); without published test vectors and an
independent review, a bug is indistinguishable from success.

**Decision impact:** do not ship it in v1. Options, in order:

1. Pair over TLS with certificate pinning and a 128-bit one-time code; derive the
   channel key with HKDF. This is boring and auditable.
2. If PAKE is required, vendor a reviewed implementation, run RFC test vectors in
   CI, and pin the exact commit.
3. Revisit when a maintained, audited package exists.

---

## 5. `CVE-2025-54881` (Mermaid XSS)

**Verdict: CONFIRMED CVE; NOT AFFECTED at the declared dependency range.**

NVD: Mermaid sequence-diagram label XSS, CVSS 5.3, published 2025-08-19
(<https://nvd.nist.gov/vuln/detail/CVE-2025-54881>). Affected ranges:

- `>= 10.9.0-rc.1, < 10.9.4`
- `>= 11.0.0-alpha.1, < 11.10.0`

Fixed in `10.9.4` and `11.10.0`.

Dependency chain in Excalidraw 0.18.1:

```
@excalidraw/excalidraw@0.18.1
└── @excalidraw/mermaid-to-excalidraw@2.2.2
    └── mermaid@^11.12.1   → resolves >= 11.12.1, patched
```

So the declared range is safe. The risk is a stale lockfile, a transitive pin, or
a future downgrade.

**Decision impact:** add a CI gate that fails if `mermaid < 11.10.0` resolves
anywhere in the tree. Keep Mermaid rendering behind the same sanitization
boundary as any other untrusted diagram source.

---

## 6. Ollama

**Verdict: PARTLY.**

| Fact | Value |
|---|---|
| Latest server release | **0.40.18** (2026-11-24) |
| Prior release | 0.40.17 |
| npm client | `ollama@0.6.4` |

Pinning `0.40.17` in a planning document is false precision. The integration
surface is `/api/chat`, `/api/tags`, and `/api/embeddings`; those are stable
across the 0.40 line.

**Decision impact:** require `>= 0.40.0`, feature-detect at startup, and show the
detected version in diagnostics. Never hard-fail on a patch mismatch.

---

## 7. Agent Skills

**Verdict: CONFIRMED.**

The spec at <https://agentskills.io/specification> defines:

- A directory with a required `SKILL.md`, optional `scripts/`, `references/`,
  `assets/`.
- YAML frontmatter: required `name` (1–64 chars, lowercase alphanumeric +
  hyphens, no leading/trailing/consecutive hyphens, must match directory name)
  and `description` (1–1024 chars). Optional `license`, `compatibility`,
  `metadata`, `allowed-tools`.
- Progressive disclosure: metadata ≈100 tokens at startup; `SKILL.md` body
  recommended under 5,000 tokens and under 500 lines; references loaded on
  demand, one level deep.
- Validation with `skills-ref validate ./my-skill`.

**Decision impact:** `skills/purlin/SKILL.md` and `skills/purlin-board/SKILL.md`
must pass `skills-ref`. Keep the body lean and move tool tables into
`references/`. The existing `skills/purlin` already uses that shape; it needs a
validation pass, not a rewrite.

---

## 8. OWASP Top 10 for Agentic Applications 2026

**Verdict: CONFIRMED.**

Published by the OWASP GenAI Security Project
(<https://genai.owasp.org/top-10-for-agentic-applications-2026/>). The ten risks:

| ID | Risk |
|---|---|
| ASI01 | Agent Goal Hijack |
| ASI02 | Tool Misuse and Exploitation |
| ASI03 | Identity and Privilege Abuse |
| ASI04 | Agentic Supply Chain Vulnerabilities |
| ASI05 | Unexpected Code Execution (RCE) |
| ASI06 | Memory & Context Poisoning |
| ASI07 | Insecure Inter-Agent Communication |
| ASI08 | Cascading Failures |
| ASI09 | Human-Agent Trust Exploitation |
| ASI10 | Rogue Agents |

**Decision impact:** the AI governance doc should map each ASI to a control. The
ones that bite Purlin hardest are ASI01/02 (tool-using agents over MCP), ASI03
(scoped tokens), ASI06 (poisoned issue/doc content entering context), and ASI10
(a rogue agent writing to the plan). ASI05 is why the MCP server must never
expose shell or arbitrary file execution.

---

## 9. FSL-1.1-Apache-2.0

**Verdict: CONFIRMED, with an SPDX correction.**

FSL is a Fair Source license that converts to Apache 2.0 or MIT **two years after
each version is made available** (<https://fsl.software/>). It permits any use
except a "Competing Use" — selling or offering the software in a way that
substitutes for the producer's product.

The canonical template is `FSL-1.1-ALv2`
(<https://github.com/getsentry/fsl.software/blob/main/FSL-1.1-ALv2.template.md>).
The long name is the license name; **`FSL-1.1-ALv2` is the SPDX identifier**.

**Decision impact:** use `FSL-1.1-ALv2` in `package.json` `license` fields and
in the license matrix. Put the long name in prose only. The two-year conversion
is per release, so a 2026 release becomes Apache-2.0 in 2028 — state the year,
not "eventually".

---

## 10. India DPDP

**Verdict: CONFIRMED.**

The Digital Personal Data Protection Rules, 2025 were notified in November 2025
(G.S.R. 846(E)) with a phased commencement:

| Date | What takes effect |
|---|---|
| 14 Nov 2025 | Rules 1, 2, 17–21 (Board constitution, immediate provisions) |
| 14 Nov 2026 | Rule 4 and the substantive obligations on data fiduciaries |
| 14 May 2027 | Remaining provisions, including consent-manager registration |

Sources: <https://dpdpaforum.org/bulletin/the-rules-2025-notified>,
<https://amsshardul.com/insight/enforcement-of-the-dpdp-act-and-notification-of-the-dpdp-rules>.

**Decision impact:** a local-first product that never transmits personal data to
Purlin-operated infrastructure has a much smaller surface, but it is not
automatically out of scope: the user is still a data fiduciary for data they put
in the app, and the hub operator may be one for team data. The privacy doc should
state the role, the lawful basis, and the breach-notification path rather than
claim exemption.

---

## 11. Stack drift

**Verdict: PARTLY.**

Registry state on 2026-11-26:

| Package | Latest | Package says | Note |
|---|---|---|---|
| `electron` | **45.5.0** | "current stable" | Fine if the doc stops naming 46 as current |
| `react` | **19.3.1** | React 19 | Fine as a major; pin the minor |
| `typescript` | **7.0.2** | 5.9 | **Stale by two majors.** 7.0 is the Go-native compiler, released 2026-07-08 |
| `better-sqlite3` | **13.2.0** | unpinned | Pin major |
| `@excalidraw/excalidraw` | **0.18.1** | `>=0.18.1` | Change to exact `0.18.1` |
| `@modelcontextprotocol/sdk` | 1.32.2 | used | Superseded by v2 packages |
| `ollama` (npm) | **0.6.4** | — | Client only; server is separate |

TypeScript 7 is not a cosmetic bump. It replaces the compiler and language server
with a Go-native implementation, with breaking changes that were deprecated
through 6.x (<https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/>).
`electron-vite` and the ESLint/type-check pipeline must be verified against it
before adoption.

**Decision impact:** either adopt TypeScript 7 deliberately (with a build spike)
or pin 5.9 with a written reason. Do not leave "5.9" in a 2026 document as if it
were current. Same for React: say "19.x" and pin in the lockfile.

---

## 12. `node:sqlite` vs `better-sqlite3`

**Verdict: PARTLY — still a valid default, no longer the only sane one.**

`node:sqlite` entered Node 22 as experimental and is stable/release-candidate in
Node 24 (<https://nodejs.org/api/sqlite.html>). Electron 45.5.0 bundles Node
**24.22.3** (release feed), so `DatabaseSync` is available in the main process
without a native rebuild.

What `better-sqlite3` still gives us:

- Mature, widely deployed API and ecosystem.
- Explicit control over WAL, busy timeout, and backup.
- Predictable prebuild story.

What `node:sqlite` gives us:

- No `electron-rebuild`, no ABI mismatch, no prebuild gap on new Electron majors.
- One less native dependency in the supply chain.

**Decision impact:** write an ADR comparing them on the actual query surface
(FTS5, JSON1, backup, user-defined functions, transactions). Default to
`node:sqlite` if it covers the surface; keep `better-sqlite3` if it does not.
This is a build-risk decision, not a performance decision.

---

## 13. Still unverified

| Item | Why it is open | Revisit |
|---|---|---|
| Excalidraw per-frame export in 0.18.1 | `exportingFrame` appears in export options but must be confirmed in the pinned `.d.ts` | At implementation spike |
| Excalidraw 0.19 release date | `exportScene` is unreleased; no date published | On next stable release |
| Electron 46 stable date | Nightlies exist; no stable | On 46 stable |
| `@cipherman/pake-js` audit status | No audit found | Before any PAKE dependency |
| TypeScript 7 + `electron-vite` compatibility | Not tested here | Build spike |
| DPDP applicability to a self-hosted hub | Legal question, not a documentation question | Before India launch |

---

## 14. What this pass changes in the package

1. **Stack table:** Electron 45.x (not 46), React 19.x, TypeScript 7 or a
   written 5.9 pin, Excalidraw `0.18.1` exact.
2. **MCP ADR:** target `2026-07-28`, use `@modelcontextprotocol/server` +
   `@modelcontextprotocol/client`, implement `server/discover`, no sessions, no
   Sampling.
3. **Presentation ADR:** custom overlay confirmed; `exportScene` is future work.
4. **Secrets ADR:** async `safeStorage` now; no `@cipherman/pake-js` in v1.
5. **Database ADR:** add the `node:sqlite` comparison.
6. **Licensing:** SPDX `FSL-1.1-ALv2`.
7. **Security doc:** map ASI01–ASI10; add the Mermaid version gate.
8. **Skill doc:** validate with `skills-ref`; keep bodies under 500 lines.
