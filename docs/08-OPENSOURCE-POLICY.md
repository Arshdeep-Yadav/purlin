# 08 — Open-source, licensing, and governance policy

**Status: DECIDED.** Owner: OSS Maintainer.
Corrigendum: the SPDX identifier is **`FSL-1.1-ALv2`**, not the long name
(verified 2026-11-26 against `fsl.software` / the Sentry template).

---

## 1. Directory-level multi-license model

Protocols, schemas, and skills are maximally open; the finished apps are
source-available and convert to Apache-2.0 two years after **each release**,
without AGPL-style copyleft.

| Path | License | SPDX | Rationale |
|---|---|---|---|
| `packages/core`, `packages/mcp`, `packages/db` | Apache License 2.0 | `Apache-2.0` | Permissive OSI license with patent grant; anyone can build compatible tools/adapters/exporters |
| `skills/purlin`, `skills/purlin-board`, `packages/ui` | MIT | `MIT` | Frictionless adoption in closed-source and GPL projects |
| `apps/desktop`, `apps/hub` | Functional Source License 1.1, Apache 2.0 Future License | **`FSL-1.1-ALv2`** | Source-available for internal use, modification, self-hosting, learning; restricts competing commercial offerings; **converts to Apache-2.0 exactly 2 years after each release** |

**Honest labeling rule:** `packages/*` and `skills/*` are **Open Source**.
`apps/desktop` and `apps/hub` are **Fair Source / Source-Available**
(`FSL-1.1-ALv2`, converting to Apache-2.0 in two years). Never call the whole
repository "open source" without this distinction. Use the SPDX id in
`package.json` `license`; use the long name in prose only.

## 2. Contributions (DCO 1.1)

Every commit carries `Signed-off-by:` (`git commit -s`), verified in CI. No CLA
for standard contributions. By submitting to a directory, contributors license
their contribution under that directory's stated license.

## 3. Dependency compliance and SBOM

| Tier | Licenses | Action |
|---|---|---|
| **Approve** | `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, `CC0-1.0` | auto-pass |
| **Flag** | `MPL-2.0`, `LGPL-2.1/3.0`, `FSL-1.1`, custom/dual | manual review |
| **Deny** | `AGPL-3.0`, `GPL-3.0` (no classpath exception), non-commercial-only, unlicensed | CI build fails |

Every tagged release publishes `sbom.cdx.json` (CycloneDX), SHA-256 checksums,
and generated `THIRD_PARTY_NOTICES.txt`.

## 4. Key exceptions to the policy

- `@excalidraw/excalidraw@0.18.1` — MIT; presentation overlay is our code.
- `better-sqlite3@13.2.0` — MIT, native; `asarUnpack` required.
- MCP SDK v2 (`@modelcontextprotocol/server`, `/client`) — Apache-2.0/MIT.
- `@cipherman/pake-js` — **not approved** (unaudited 0.1.x).
