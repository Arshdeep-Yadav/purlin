# 08 — Feature list, ranked

**Status: DECIDED.**
Score = `Impact × 2 − Effort`, both 1–5. Higher is better. Tier is the shipping
decision, not the score.

---

## 1. Ranked backlog

| # | ID | Feature | Impact | Effort | Score | Tier | Why it earns its place |
|---:|---|---|---:|---:|---:|---|---|
| 1 | F-39 | Backup, restore, integrity check | 5 | 1 | **9** | P0 | The product's promise is "you own the data"; this makes it true |
| 2 | F-06 | Issue detail with inline field editing | 5 | 2 | **8** | P0 | The core loop; every other screen feeds it |
| 3 | F-14 | Board persistence + thumbnails | 5 | 2 | **8** | P0 | A whiteboard that loses work is worse than no whiteboard |
| 4 | F-19 | AI provider adapter (local + BYOK) | 5 | 2 | **8** | P0 | Unlocks every AI feature without per-seat cost |
| 5 | F-32 | MCP server over stdio | 5 | 2 | **8** | P0 | The differentiator for coding-agent users |
| 6 | F-01 | Local workspace + SQLite | 5 | 3 | **7** | P0 | Foundation; no shortcut exists |
| 7 | F-02 | Issue CRUD + stable identifiers | 5 | 3 | **7** | P0 | Referenceable work items are the unit of everything |
| 8 | F-04 | List view with filter/group/sort | 5 | 3 | **7** | P0 | The default working surface |
| 9 | F-13 | Embedded Excalidraw | 5 | 3 | **7** | P0 | The other half of the pitch |
| 10 | F-25 | Op log + HLC + outbox | 5 | 3 | **7** | P0 | Retrofitting sync later is a rewrite |
| 11 | F-03 | Command palette | 4 | 2 | **6** | P0 | Makes the product feel fast before it is feature-complete |
| 12 | F-05 | Board view with drag between states | 4 | 2 | **6** | P0 | The "see the shape" job |
| 13 | F-07 | Cycles | 4 | 2 | **6** | P0 | Turns a backlog into a plan |
| 14 | F-09 | Comments + activity feed | 4 | 2 | **6** | P0 | Team mode is meaningless without discussion |
| 15 | F-10 | Full-text search (FTS5) | 4 | 2 | **6** | P0 | 300 issues is already past scrolling |
| 16 | F-15 | Frames as slides | 4 | 2 | **6** | P0 | Cheap; makes presentation discoverable |
| 17 | F-20 | AI draft / improve / split actions | 4 | 2 | **6** | P0 | The visible payoff of the adapter |
| 18 | F-26 | Hub server + PAKE pairing | 5 | 4 | **6** | P1 | The team story; hard but bounded |
| 19 | F-28 | Conflict inbox | 4 | 2 | **6** | P1 | Makes LWW honest instead of lossy |
| 20 | F-30 | RBAC (owner/admin/member/viewer/agent) | 4 | 2 | **6** | P1 | Required before any hub exposure |
| 21 | F-34 | Scoped MCP tokens | 4 | 2 | **6** | P1 | Agents must not inherit a human session |
| 22 | F-35 | Product skill bundle | 4 | 2 | **6** | P1 | Without it, agents use the tools badly |
| 23 | F-37 | Import/export (.purlin, JSON) | 4 | 2 | **6** | P1 | Exit rights and migration |
| 24 | F-40 | Signed auto-update | 4 | 2 | **6** | P1 | Shipping without it strands v1 users |
| 25 | F-16 | Presentation overlay | 4 | 3 | **5** | P0 | Verified: Excalidraw does not ship this |
| 26 | F-17 | Speaker notes, timer, next-slide | 3 | 1 | **5** | P1 | The difference between demo and presentation |
| 27 | F-38 | Markdown / CSV export | 3 | 1 | **5** | P1 | Cheap, high trust |
| 28 | F-08 | Modules | 3 | 2 | **4** | P1 | Needed once projects exceed ~3 workstreams |
| 29 | F-11 | Saved views | 3 | 2 | **4** | P1 | Power users only, but they are the buyers |
| 30 | F-12 | Docs editor | 4 | 4 | **4** | P1 | Important, but the issue model carries v1 |
| 31 | F-18 | Deck → PDF | 3 | 2 | **4** | P2 | Expected, not differentiating |
| 32 | F-21 | "Ask this workspace" RAG | 4 | 4 | **4** | P2 | High wow, high cost; ship after the basics |
| 33 | F-22 | Board frame → written spec | 3 | 2 | **4** | P2 | Strong workflow, needs good models |
| 34 | F-23 | Spec → issue proposals | 3 | 2 | **4** | P2 | Same |
| 35 | F-31 | Audit log | 3 | 2 | **4** | P2 | Required for team trust, not for solo |
| 36 | F-33 | MCP over HTTP | 3 | 2 | **4** | P2 | Remote agents; stdio covers v1 |
| 37 | F-24 | Local embeddings | 3 | 3 | **3** | P2 | Enables RAG offline |
| 38 | F-36 | Cairn bridge | 3 | 3 | **3** | P2 | High value for this user, zero for others |
| 39 | F-27 | Mesh LAN sync | 3 | 4 | **2** | P3 | Optimization; hub already works |
| 40 | F-29 | Presence | 2 | 2 | **2** | P3 | Nice, not load-bearing |
| 41 | F-41 | Issue templates | 2 | 2 | **2** | P3 | Add when users ask twice |
| 42 | F-44 | Board real-time collaboration | 3 | 4 | **2** | P3 | Yjs is ready; the UX is not |
| 43 | F-45 | Doc real-time collaboration | 3 | 4 | **2** | P3 | Same |
| 44 | F-42 | Timeline view | 2 | 3 | **1** | P3 | Gantt gravity well; resist |
| 45 | F-43 | Calendar view | 2 | 3 | **1** | P3 | Low value for this user |
| 46 | F-46 | Native mobile app | 2 | 5 | **−1** | Cut | A responsive read-only web view is enough |

## 2. Tier definitions

| Tier | Meaning | Rule |
|---|---|---|
| P0 | v1.0 cannot ship without it | The product is not coherent otherwise |
| P1 | v1.0 if the milestone holds | Cut one at a time under schedule pressure |
| P2 | v1.1 | Designed now, built after launch signal |
| P3 | Opportunistic | Only with a named user request |
| Cut | Not planned | Revisit only if the strategy changes |

## 3. v1.0 slice (P0 only)

Workspace + SQLite · issues + identifiers · list view · board view · issue
detail · cycles · comments · search · command palette · Excalidraw embed · board
persistence · frames as slides · presentation overlay · AI adapter + draft
actions · op log + HLC · backup/restore.

That is **18 features**, and it is still a large build. It is also the smallest
set that delivers the pitch: *plan, draw, present, and hand it to an agent.*

## 4. Deliberately cut (and why)

| Cut | Reason |
|---|---|
| Gantt / dependency scheduling | Different product; the timeline view already strains |
| Time tracking | Payroll-adjacent, not planning |
| Public roadmap + voting | A second product with a second audience |
| Plugin marketplace | Security surface with no v1 demand |
| SSO / SAML / SCIM | Target is ≤ 8 seats |
| Chat / DMs | Comments + MCP messages cover the need |
| Autonomous AI agents | Violates "AI proposes, human commits" |
| Custom fields | Schema explosion; `metadata_json` is an escape hatch, not a feature |
| Webhooks / Zapier | Integration tax before product-market fit |
| Mobile native | Read-only responsive view, later |
| Offline audio/video calls | Not a planning tool |

## 5. Deferred with a trigger

| Deferred | Build when |
|---|---|
| SQLCipher vault encryption | A regulated user or a lost-laptop incident |
| Board/doc real-time collab | Conflict rate or user requests justify the UX work |
| Mesh sync | Hub latency complaints on LAN |
| MCP HTTP | A user runs agents on a different machine than the hub |
| RAG | Local embedding quality is good enough to trust citations |
| Timeline | 3+ requests from paying users |
| Templates | The same issue shape is created 20+ times |

## 6. Feature → requirement trace

Every feature maps to at least one requirement ID in the PRD. The mapping lives
in `packages/core/src/trace.ts` as a literal record, so a deleted requirement
breaks the build rather than silently orphaning a feature:

```ts
export const FEATURE_TRACE = {
  'F-06': ['FR-IS-3', 'FR-IS-5'],
  'F-16': ['FR-PR-1', 'FR-PR-2', 'FR-PR-3'],
  // ...
} as const;
```
