# 00 — Brand, logo, design language, and UX flows

**Status: DECIDED — Design System v1.0.**
Owner: Design Lead. Replaces the earlier inline rafter/cross-beam SVG and the
old `07-PRODUCT-DESIGN.md` motion rule (`--m-route: 240ms`).

Assets: [`assets/brand/`](../assets/brand/). Research corrigenda:
[`research/2026-11-VERIFICATION.md`](research/2026-11-VERIFICATION.md).

---

## 1. Identity, positioning, voice

| | |
|---|---|
| Name | **Purlin** — the horizontal beam that carries roof rafters |
| Metaphor | Quiet structural strength. Never decorative; carries load across spans without sagging |
| Product line | **Hold the roof up.** |
| Full line (meta/hero) | *Plan, draw, present, and hand it to your agent — offline on your disk.* |
| Voice | Plain, concrete, technical, non-promotional. Active verbs: `Create issue`, `Present board`, `Revert sync`. No marketing fluff. |
| Copy rule | Never use `✨` to label AI. Label AI by the job: `Draft acceptance criteria`, `Split into sub-issues`. |

Naming mechanics, shortlist, and rename cost: retained in
[`OPEN-QUESTIONS.md`](OPEN-QUESTIONS.md) Q1 (default: Purlin; `prolin` retired).

---

## 2. The mark

### 2.1 Concept

**A single continuous beam, folded once.** The monogram `P` is one closed
contour; the bowl's upper-right corner is a **45° chamfer** — a beam end cut /
roof pitch. The counter is the space the roof carries. No gradient, no shadow,
no accent in the logo.

Why this replaces the old mark: the old SVG drew two rafters and a cross-beam —
*a picture of a purlin* — which needs explaining, competes with Excalidraw's
iconography, and does not reduce to 16 px. The chamfered `P` is a monogram
first, a structural hint second.

### 2.2 Construction — 24×24 grid

```
Outer:  M6 21V3h8.5l4.5 4.5v6.5H9V21H6Z
Inner:  M9 6h7v6.5H9V6Z          (counter, fill-rule="evenodd")

Stem       x = 6..9, y = 3..21          (3-unit stroke, 18 tall)
Bowl top   y = 3, x = 6..14.5
Chamfer    (14.5,3) → (19,7.5)           45°, 4.5 units
Bowl right x = 19, y = 7.5..14
Bowl base  y = 14, x = 9..19
Counter    x = 9..16, y = 6..12.5
fill="currentColor"  stroke="none"  fill-rule="evenodd"
```

| Variant | File | Use | Minimum |
|---|---|---|---|
| Primary (filled) | `purlin-mark.svg` | UI, sidebar, lockups | **16 px** |
| Display (stroke) | `purlin-mark-stroke.svg` | Hairline / large sizes | 24 px, stroke 3 |
| Favicon | `purlin-favicon.svg` | Tab, 32-unit tile `#1C1916` + `#F2EDE4` | 16 px |
| App icon | `purlin-app-icon.svg` | 512-unit, `rx=114`, same two colors | 32 px rendered |
| Wordmark | `purlin-wordmark.svg` | `<text>`, Inter 600 | 16 px cap height |
| Lockups | `purlin-lockup-{horizontal,stacked}.svg` | Mark + wordmark | — |

- **Wordmark:** `Purlin` / `purlin` in **Inter Variable SemiBold (600)**,
  tracking **−0.035em** (−0.025em for title case), cap-height aligned with the
  beam. Optical sizing on. No custom glyph hacks. `<text>` SVGs assume Inter —
  **embed Inter or convert to paths before distribution**.
- **Clear space:** one mark-width on all sides. **Minimum:** 16×16 favicon /
  menubar, 24×24 sidebar, 512×512 app-icon source.
- **Monochrome:** `currentColor`, inherits theme. App icon is fixed two-color.
  **Accent never appears in the logo.** Accent is UI-only.
- **Forbidden:** neon glow, glass blur, rainbow/linear gradients, 3D bevels,
  shadows, rotation, stretching, recoloring the chamfer or counter separately.

### 2.3 Directions considered

| Direction | Verdict |
|---|---|
| **Chamfered P** | **Chosen.** Survives 16 px, one contour, monochrome, ownable. |
| The Joint (beam + rafter at a notched joint) | Good *motion* variant (beam sliding into joint), poor static mark at 16 px. |
| Span (roof on overhanging beam) | Reads as a house icon; rejected. |

### 2.4 The two-icon pair (candidates 1 and 2)

Two marks from the refinement sheets are kept as a **controlled pair**, not a
generic icon set. **Candidate 1 is the only logo; candidate 2 is an in-product
feature icon (Present), never a second logo.** The full A–H / 1–12 candidate
library is assigned to features in [`FEATURE-ICONS.md`](FEATURE-ICONS.md).
They share the 24-unit grid, 3-unit stroke, square caps, and the same counter
logic; they differ only in the bowl's end cut.

| Icon | File | Form | Metaphor | Assigned to |
|---|---|---|---|---|
| **1 — Chamfer** | `purlin-mark.svg`, `purlin-mark-stroke.svg` | one 45° cut | *the beam carries the load* → the plan itself | Product/app icon, workspace and plan identity |
| **2 — Double chamfer** | `purlin-mark-double-chamfer.svg`, `-stroke.svg` | two 45° cuts around a short end rail | *the load reaches an edge* → a frame boundary / next slide | Board route + Present action only |

**Assignment rule:** assign only where the metaphor matches. Neither icon is a
badge for AI, sync, decisions, conflicts, cycles, or settings. Those use a
separate monoline family on the same grid; forcing metaphor-unrelated features
onto these two marks would blur both meanings.

**Why these two, in cognitive terms:**

- **Semantic mapping (Norman):** shape resembles function — a carrying beam for
  identity, a beam end for a frame edge.
- **Gestalt closure / good continuation:** the eye completes the chamfer as a
  folded member; both marks stay one contour.
- **Von Restorff (isolation):** one distinct mark for identity; the near-identical
  sibling is recognisably related but not confused with it.
- **Hick's law:** two related marks cost less choice than a large bespoke set;
  the rest of the vocabulary stays monoline and predictable.
- **Fitts's law / recognition over recall:** 16px glyph in a 28px hit target;
  pair with a text label on first use, icon-only only after learning.
- **Figure-ground:** the counter must stay open at 16px; verified by canvas
  render at 24px for both marks.

---

## 3. Tokens

### 3.1 Color — OKLCH, warm neutrals, one accent

Dark default; light is a calibrated peer, never an inversion. Source of truth:
[`assets/brand/brand.css`](../assets/brand/brand.css).

```css
:root {
  --bg-canvas:     oklch(0.165 0.004 70);
  --bg-surface:    oklch(0.195 0.005 70);
  --bg-raised:     oklch(0.225 0.006 70);
  --bg-overlay:    oklch(0.255 0.007 70);
  --border-subtle: oklch(0.270 0.006 70);
  --border-strong: oklch(0.350 0.008 70);
  --text-primary:   oklch(0.955 0.003 70);
  --text-secondary: oklch(0.720 0.006 70);
  --text-tertiary:  oklch(0.560 0.008 70);
  --text-inverse:   oklch(0.170 0.004 70);

  --accent:       oklch(0.620 0.170 275);
  --accent-hover: oklch(0.670 0.170 275);
  --accent-muted: oklch(0.320 0.060 275);
  --accent-text:  oklch(0.800 0.110 275);

  --st-backlog:   oklch(0.620 0.006 70);
  --st-unstarted: oklch(0.660 0.050 250);
  --st-started:   oklch(0.760 0.130 75);
  --st-completed: oklch(0.680 0.120 150);
  --st-canceled:  oklch(0.620 0.090 25);
  --egress-cloud: oklch(0.740 0.150 55); /* non-dismissible cloud badge */
  --danger: oklch(0.630 0.170 25);
  --success: oklch(0.680 0.120 150);
  --warning: oklch(0.760 0.130 75);
}

[data-theme="light"] {
  --bg-canvas:     oklch(0.985 0.002 70);
  --bg-surface:    oklch(0.965 0.003 70);
  --bg-raised:     oklch(1 0 0);
  --bg-overlay:    oklch(1 0 0);
  --border-subtle: oklch(0.910 0.004 70);
  --border-strong: oklch(0.840 0.006 70);
  --text-primary:   oklch(0.220 0.006 70);
  --text-secondary: oklch(0.440 0.008 70);
  --text-tertiary:  oklch(0.580 0.008 70);
  --accent:       oklch(0.550 0.180 275);
  --accent-muted: oklch(0.930 0.030 275);
}
```

Rules: accent on focus rings, selected indicator, primary CTA, link text —
nowhere else. Status colors on icons/labels only, never row fills. No gradients
except one 1px top highlight on raised panels. Borders carry structure; shadows
only on overlays. Color is never the only carrier of state.

### 3.2 Type, spacing, radius, elevation

| Role | Family | Size / line | Weight | Tracking |
|---|---|---|---|---|
| UI base | Inter Variable | 13 / 20 | 450 | −0.006em |
| UI small / meta | Inter Variable | 11 / 14 | 500 | 0.01em |
| Row title | Inter Variable | 13 / 20 | 500 | −0.006em |
| Section heading | Inter Variable | 15 / 22 | 600 | −0.01em |
| Page title | Inter Variable | 20 / 26 | 600 | −0.02em |
| Empty state | Inter Variable | 24 / 30 | 600 | −0.025em |
| IDs / timers / counts | JetBrains Mono | 11 / 14 | 500 | `tabular-nums` |
| Code | JetBrains Mono | 12 / 18 | 450 | 0 |

Spacing `2 4 6 8 12 16 24 32 48 64`. Radius `--r-xs 4`, `--r-sm 6`, `--r-md 8`,
`--r-lg 10`, `--r-full 999`; nothing above 10 except pills. Elevation L0 none,
L1 `0 4px 16px oklch(0 0 0/.24), 0 1px 0 oklch(1 0 0/.04) inset`, L2
`0 16px 48px oklch(0 0 0/.36), 0 1px 0 oklch(1 0 0/.05) inset`.

### 3.3 Motion — zero-latency contract

| Token | Duration | Easing | Use |
|---|---|---|---|
| `--m-micro` | 120ms | `cubic-bezier(.2,0,0,1)` | hover, press, checkbox |
| `--m-panel` | 180ms | same | popover, sidebar, detail pane |
| `--m-route` | **0ms** | — | **instant route swap — no fade-in that mimics latency** |
| `--m-drag` | spring(420,32) | — | board cards, list reorder only |

`prefers-reduced-motion: reduce` collapses all durations to 0ms and disables the
drag spring. Optimistic updates do not animate their result — they just appear.
**There is no loading state to animate.** See
[`01-ZERO-LATENCY-ARCHITECTURE.md`](01-ZERO-LATENCY-ARCHITECTURE.md).

Logo motion (rare): the beam slides into the joint from +0.5 unit and stops,
≤120ms, once, disabled under reduced motion. No spinning `P`, no bounce.

---

## 4. Core UX flows

**Capture.**
`Any screen → C → inline quick-create bar (0ms mount) → title + Enter →
optimistic row (0ms) → SQLite WAL commit (<4ms) + op_log append → silent ID
reconciliation.`

**Board → presentation.**
`Issue/Project → G then B → full-bleed Excalidraw (pre-warmed chunk) → draw in
named Frames → badges [1][2][3] → Alt+Shift+P → Presenter (notes/timer/next) +
Audience (clean 16:9) → Esc → restore exact pan/zoom.`

**AI proposal & human commit.**
`Issue/Frame → Cmd+K → AI action → PolicyEngine local-only check → Redactor →
stream tokens + citations → structured Proposal Diff Card (nothing written) →
human Confirm → one CommandBus transaction + activity attribution.`

**Agent handoff.**
`Agent → workspace_brief() + get_issue("PUR-142") + read_board(frame) →
implement + test → add_comment(evidence + commit sha) + log_decision(rationale)
→ update_issue(state: "In Review").`

---

## 5. Layout, components, keyboard, accessibility

Window min 1024×700; sidebar 232px → 48px rail (`Ctrl/Cmd+\`); top bar 44px;
content padding 24×20; row 36px (32 compact); issue properties 280px; palette
640×480 at 12vh; docs measure 720px; board full-bleed.

Components: button 28px/4px, icon button 28×28, input 28px, tag 20px, avatar
20/24/32, row 36px selected = 2px accent left bar, toast bottom-center 4s max
2, dialog ≤480px, palette 32px rows.

Keyboard: `Cmd/Ctrl+K`, `C`, `G→I/M/B`, `[`/`]`, `J/K`, `Enter`, `X`, `E`,
`Shift+E`, `A`, `S`, `P`, `L`, `Ctrl/Cmd+Enter`, `Esc`, `?`, `Ctrl/Cmd+\`,
`Alt+Shift+P`. Every action also in the palette.

Accessibility: Tab order visual, focus 2px accent 2px offset never removed,
`aria-label` only for icon-only controls, live regions for sync/save/AI/toast,
board actions mirrored in menus, distinct state icon shapes, contrast ≥4.5:1
body / ≥3:1 large and meaningful borders, reduced motion at token level, 200%
zoom collapses properties to a drawer.

**Anti-slop:** no gradient text, glass, neon, emoji in chrome, card grids where
a list is denser, `AI ✨`, placeholder lorem, >10px radius, shadows on
non-overlays, animation >240ms, non-tabular numbers, more than one accent region.

---

## 6. Asset pipeline and verification

Build emits favicon.ico, 16/32 PNG, apple-touch-icon, 192/512/maskable PNG,
ICNS/ICO, plus the SVGs and `brand.css`. `preview.html` renders all sizes on
light and dark. No raster in repo.

Verified 2026-11-26 without image input:

| Check | Result |
|---|---|
| SVG well-formed, `viewBox`, `evenodd`, `currentColor`, no script/href | Pass |
| Browser loads all SVGs; 0 console errors | Pass |
| Canvas render → ASCII at 32px shows full `P` with counter; app icon not clipped | Pass |
| WCAG: `#F2EDE4` on `#1C1916` = **15.01**; dark text on canvas = **16.03** | Pass |

Not done here: raster export (build step), font-to-path embedding, automated
visual regression. Re-run `assets/brand/preview.html` in a browser before ship.

---

## 7. Superseded

Old inline SVG (rounded square, two vertical rafters, one accent cross-beam) and
the old `--m-route: 240ms` type/motion table. Product content from old
`07-PRODUCT-DESIGN.md` lives here; nothing else references it.
