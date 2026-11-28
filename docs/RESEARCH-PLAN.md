# Research plan

**Status: ACTIVE.**
Purpose: stop the planning package from encoding plausible-sounding 2026 claims
that are wrong, unshipped, or unsupported by a library we would actually depend
on. Every claim that can change an architecture decision gets a primary source
and a verdict before it is allowed into a locked document.

Last full pass: **2026-11-26**. Next scheduled pass: **2027-01-15** (or on any
trigger below, whichever comes first).

---

## 1. Rules of evidence

| Tier | Source | Allowed use |
|---|---|---|
| **P1** | Specification, RFC, vendor API reference, release notes, CVE record, license text | Can settle a decision |
| **P2** | Official blog, changelog, maintainer statement, package registry metadata | Can settle a decision if P1 is unavailable |
| **P3** | Reputable secondary reporting, security vendor write-up | Corroboration only |
| **P4** | Forum post, AI summary, unattributed blog | Lead generation only; never cited as fact |

Verdicts are one of:

- **CONFIRMED** — P1/P2 source says it, in the version we would ship.
- **PARTLY** — true in a different version, scope, or with a material caveat.
- **UNSHIPPED** — true on `main`/nightly, not in any installable release.
- **FALSE** — contradicted by a P1/P2 source.
- **UNVERIFIED** — no acceptable source found. Treat as an assumption, not a fact.

Two extra rules:

1. **Version-pin every claim.** "Excalidraw supports X" is meaningless without a
   version. A changelog entry above `## Unreleased` is not a shipped feature.
2. **Registry metadata is evidence.** Latest published version, publish date,
   maintainer count, and dependency list are facts. They are often enough to
   reject a dependency without reading its code.

---

## 2. Priority queue

Ranked by `risk × cost of being wrong`. A wrong database choice costs a rewrite;
a wrong Ollama patch number costs a one-line edit.

| # | Question | Risk | Why it can hurt | Primary source | Acceptance criterion | Timebox |
|---|---|---|---|---|---|---|
| R1 | Is `exportScene` available in the Excalidraw version we pin? | **Critical** | Export, thumbnails, and presentation all depend on it | npm registry + package `.d.ts` + changelog | Exact API present in `dist/types` of the pinned version | 30 min |
| R2 | Does the open-source Excalidraw package ship presentation mode? | **Critical** | Decides build-vs-buy for the signature feature | Package exports, source tree, docs | A named export or documented prop exists, or the overlay is confirmed necessary | 45 min |
| R3 | Which MCP spec revision and SDK line do we target? | **Critical** | Wrong SDK means rewriting transport, auth, and tool registration | `modelcontextprotocol.io` spec + SDK README | Revision date, transport model, and package names verified | 45 min |
| R4 | Is the sync `safeStorage` API removed in the Electron we ship? | **High** | Secrets fail at runtime on upgrade; Linux falls back to plaintext | Electron API docs + breaking-changes | Removal version and async replacement signatures verified | 30 min |
| R5 | Is `@cipherman/pake-js` safe to depend on for LAN pairing? | **High** | A PAKE bug leaks the hub password; 0.1.x with one maintainer is a supply-chain risk | Registry metadata + repo + test vectors | Published audit or ≥1.0 with independent review, or reject | 45 min |
| R6 | Does the Mermaid CVE affect our dependency graph? | **High** | XSS in a local-first app is still account/session compromise | NVD/CVE + dependency tree | Affected range compared with resolved tree; override or disable path | 30 min |
| R7 | Is `node:sqlite` viable in Electron's bundled Node? | **Medium** | Removing a native module removes the worst packaging failure | Node docs + Electron release metadata | Stability level and API parity for our query surface | 60 min |
| R8 | What is the current stable Electron / React / TypeScript? | **Medium** | Stack table drifts; TypeScript 7 is a compiler rewrite | Registry + release feeds | Versions and support windows recorded | 15 min |
| R9 | Does our Agent Skill comply with the published spec? | **Medium** | A non-compliant skill silently never loads | `agentskills.io/specification` | `skills-ref validate` passes; name matches directory | 30 min |
| R10 | Is the OWASP Agentic Top 10 real and current? | **Medium** | Security doc cites a framework that may not exist | OWASP GenAI site | Ten IDs and titles recorded | 20 min |
| R11 | What does FSL-1.1-Apache-2.0 actually permit? | **Medium** | Wrong license text is a legal defect, not a typo | FSL license text | SPDX id, conversion trigger, competing-use clause | 30 min |
| R12 | What is the India DPDP compliance timeline? | **Low** | Only matters if we market there in v1 | MeitY notification / PIB | Phase dates and which obligations they cover | 20 min |
| R13 | Is Ollama's API stable across the versions we support? | **Low** | A pinned patch number is brittle, not a contract | Ollama API docs + releases | Minimum version + endpoints we call | 20 min |
| R14 | Can Excalidraw frames be exported individually at high resolution? | **High** | Thumbnails and slide previews depend on it | Export docs + types | `exportingFrame` or equivalent verified in pinned version | 30 min |

---

## 3. Work packages

### WP-1 — Excalidraw capability audit (R1, R2, R14)

**Deliverable:** `docs/research/excalidraw-capability-matrix.md`

For the pinned version, record for each capability: exported symbol, signature,
whether it is documented, and a minimal usage snippet.

Capabilities: load scene, read/update elements, frames, per-frame export,
PNG/SVG/JSON export, image cache, viewport control, presentation, laser pointer,
collaboration hooks.

**Kill criterion:** if per-frame export is absent, presentation thumbnails must
be generated by rendering the scene once and cropping, and that cost goes into
the latency budget.

### WP-2 — Protocol and SDK audit (R3)

**Deliverable:** section in `docs/research/2026-11-VERIFICATION.md` plus an ADR.

Record: spec revision, transport changes, session model, required result fields,
deprecated features, SDK package split, and the minimum client capability set.
Then write the MCP surface against the *shipped* SDK, not against blog prose.

**Kill criterion:** if the SDK does not implement the revision we cite, we target
the SDK's supported revision and say so.

### WP-3 — Secrets and pairing audit (R4, R5)

**Deliverable:** `docs/research/secrets-and-pairing.md`

- Enumerate every secret: AI keys, hub token, MCP tokens, TLS key, pairing code.
- For each: storage location, threat model, rotation, and failure mode.
- Evaluate async `safeStorage` on all three platforms, including Linux
  `basic_text` fallback.
- Evaluate PAKE options against: published test vectors, audit status,
  maintenance, and bundle size.

**Kill criterion:** no unaudited 0.x crypto library in the trust path. If no
acceptable PAKE exists, v1 pairing uses a short-lived high-entropy code over
TLS with certificate pinning, and PAKE is deferred.

### WP-4 — Dependency and supply-chain audit (R6, R7, R8, R13)

**Deliverable:** `docs/research/dependency-audit.md`

- Generate the real tree, not the intended one.
- Check every direct dependency for: last publish, maintainers, install scripts,
  native code, and known CVEs.
- Compare `better-sqlite3` with `node:sqlite` on: API coverage, Electron rebuild
  story, backup semantics, FTS5, and JSON1.
- Record the support window for Electron majors.

### WP-5 — Standards and governance audit (R9, R10, R11, R12)

**Deliverable:** `docs/research/standards-and-licensing.md`

- Validate both skills with `skills-ref`.
- Map each OWASP ASI risk to a control or an accepted risk.
- Confirm license text and SPDX id per package.
- Record DPDP phase dates and whether a local-first, no-cloud product is in scope.

---

## 4. Triggers for an out-of-band re-check

Do not wait for the scheduled pass when any of these happen:

| Trigger | Re-check |
|---|---|
| Excalidraw publishes a stable release after 0.18.1 | R1, R2, R14 — `exportScene` is a breaking rename |
| Electron 46 reaches stable | R4 — sync `safeStorage` removal |
| MCP publishes a new revision | R3 — stateless core, MRTR, deprecations |
| Any dependency publishes a security advisory | R6, WP-4 |
| We add a cloud AI provider | Egress policy, key handling, retention |
| We ship the hub to anyone outside the LAN | Threat model, pairing, TLS, DPDP |
| TypeScript 7 becomes the default in `electron-vite` | R8, build pipeline |

---

## 5. Output format

Each research file starts with:

```markdown
# <topic>

**Question:** one sentence.
**Verdict:** CONFIRMED | PARTLY | UNSHIPPED | FALSE | UNVERIFIED
**Checked:** YYYY-MM-DD
**Affects:** ADR-xxx, FR-xxx, NFR-xxx
```

Then:

1. **Answer** — three sentences, no hedging.
2. **Evidence** — quote plus URL, one block per source.
3. **What this changes** — the exact doc or code decision.
4. **What is still unknown** — explicit, with a date to revisit.

No research file is allowed to end with "further investigation is needed" unless
it names the investigation, the owner, and the date.

---

## 6. Definition of done

- [ ] Every **Critical** and **High** item has a verdict and a source.
- [ ] Every verdict that contradicts the planning package has a correction entry.
- [ ] Every correction has a named ADR or doc edit.
- [ ] No locked document cites an `UNSHIPPED` capability as available.
- [ ] No security control depends on an unaudited 0.x package.
- [ ] The stack table matches the registry, with a deliberate pin or range.
