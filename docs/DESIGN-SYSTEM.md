# Design system — Purlin app shell

**Status:** direction from the 2026-11-28 `tastemaker` + `better-layout` audit;
implementation in `apps/desktop/src/renderer/{tokens.css,app.css}`. The mark and
wordmark live in `assets/brand/` and are locked — do not recolor or reinterpret.

## Thesis

Purlin is a quiet, offline-first structural tool: warm near-black neutrals,
hairline structure, 36px rows, and one indigo-violet accent confined to focus,
selection, links and a **single** committed CTA. Density and plain verbs carry
the interface. It is not a generic indigo SaaS: no gradients, card-grid carpets,
✨ AI badges, decorative color blocks, or motion that mimics loading.

## Token contract

Reuse the existing brand tokens: `--bg-canvas/surface/raised/overlay`,
`--text-primary/secondary/tertiary`, `--accent` (focus/selection only),
`--accent-muted`, `--accent-text`, `--st-*` state colors, `--danger`,
`--r-xs/sm/md/lg/full`, `--m-micro: 120ms`, `--m-panel: 180ms`, `--m-route: 0ms`.

Added tokens (defined in **both** `tokens.css` and `assets/brand/brand.css`):

| Token | Dark | Light | Purpose |
|---|---|---|---|
| `--accent-solid` | `oklch(0.55 0.18 275)` | same | filled CTA only |
| `--accent-fg` | `oklch(0.985 0.002 70)` | `oklch(0.220 0.006 70)` | label on solid, ≥4.5:1 |
| `--border-control` | `oklch(0.52 0.008 70)` | `oklch(0.64 0.008 70)` | interactive outlines, ≥3:1 |
| `--bg-app` | `oklch(0.165 0.004 70)` | `oklch(0.985 0.002 70)` | app background |
| `--font-ui` / `--font-mono` | from brand stacks | same | one source for type stacks |

`--border-subtle` is for dividers only; never for a control outline (1.13:1 on
raised is invisible). The default button is a ghost; one primary per view uses
`--accent-solid` with `--accent-fg`.

## Layout rhythm

- 8px inside a group, 16px between groups; shared top edge on headers.
- One spacing step per level of subordination; no arbitrary paddings.
- Logical properties (`padding-inline-start`, `margin-inline-end`) for anything
  direction-dependent.
- Content bleeds, controls float inside layout margins; primary actions never
  parked where resize or scroll clips them.
- Breakpoints come from the content, not device presets; prefer container queries.

## Signature surface — Issues

Top-aligned row: h1 20/26, tabular mono count trailing, one bordered capture
unit (input + Triage toggle + single solid CTA). Filters stay a quiet hairline
row. Accent appears only as the 2px selected-row bar and the focus ring.
Empty stage: monochrome mark, "Nothing here yet" (24/30), one plain sentence,
and a real `C` button that focuses the capture input — the help affordance and
the recovery action are the same control.

Windows uses a real six-size `.ico` (16–256px) rendered from the same SVG in
separate short-lived Electron processes; BrowserWindow resolves the `.ico` on
win32 and the PNG elsewhere. Renderer URLs are relative (`./icon.png`) so they
resolve under `file://` in the packaged app.

The app icon is the fixed warm-dark tile with the off-white mark, exported from
`assets/brand/purlin-app-icon.svg` to `apps/desktop/build/app-icon.png` and shown
in the topbar, windows, tab and installer. The mark never takes the accent.

Keyboard focus is a 2px `--accent` outline with a 1px offset on every
interactive element. Secondary buttons get a 1px press shift; the solid primary
keeps its scale press. Page headers carry one hairline underline.

Settings → Providers: first-run setup is three numbered hairline steps at 12px
`--text-secondary`, with commands in `--font-mono` chips on `--bg-raised`. No
card carpet, no accent badge — the accent stays reserved for focus and the
single committed CTA. Field hints are 11px secondary, not tertiary.

## Motion

Restrained app-shell only: toast enter/exit, newest chat bubble, Applied pill,
GPU-friendly cycle progress. No command-palette or route motion (`--m-route:
0ms`). All movement is transform/opacity, under 300ms, uses existing curves, and
inherits the reduced-motion collapse.

## Non-goals

Gradients, generic purple/indigo SaaS cards, emoji-as-icons, text walls where a
visual could carry the meaning, marketing-style hero timelines in the app shell,
skeleton/spinner/loading selectors (zero-loading contract).
