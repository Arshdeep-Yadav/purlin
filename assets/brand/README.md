# Purlin brand assets

Open, hand-authored SVG. No raster, no fonts embedded, no gradients. See
`docs/00-BRAND-AND-DESIGN-LANGUAGE.md` for rules. In-product feature icons
(candidates A–H / 1–12) are in `feature-icons.svg`, documented in
`docs/FEATURE-ICONS.md`; they are **not** logos.

## Mark

| File | Use | Notes |
|---|---|---|
| `purlin-mark.svg` | Primary. 24-unit grid, `fill="currentColor"`, `fill-rule="evenodd"`. | Filled monogram "P", 45° chamfer on the bowl. Minimum 16 px. |
| `purlin-mark-stroke.svg` | Display / hairline. 24-unit grid, `stroke="currentColor"`. | 3-unit stroke. Prefer the filled mark at ≤24 px. |
| `purlin-mark-double-chamfer.svg` | Feature icon — **Present** (not a logo). Filled, `currentColor`. | Two 45° cuts around a short end rail: "beam reaches an edge". |
| `purlin-mark-double-chamfer-stroke.svg` | Display variant of candidate 2. | Same geometry, 3-unit stroke. |
| `purlin-favicon.svg` | Browser tab. 32-unit. | Warm-dark rounded square, mark in off-white. |
| `purlin-app-icon.svg` | OS app icon. 512-unit. | Same treatment; export to PNG/ICO in the build. |
| `purlin-wordmark.svg` | Type-only lockup. | `<text>`; Inter is recommended, falls back to system sans. |
| `purlin-lockup-horizontal.svg` | Mark + wordmark, horizontal. | Mark height = cap height. Clear space = 1 mark width. |
| `purlin-lockup-stacked.svg` | Mark + wordmark, stacked. | Mark centered above. Clear space = 1 mark width. |
| `brand.css` | Tokens. | Warm neutrals, one indigo-violet accent, Inter + JetBrains Mono. |

## Color

- Mark is `currentColor`. It inherits. Do not hard-code a fill in the primary mark.
- On transparent, use `--purlin-text-primary` (light) / `--purlin-text-inverse` (dark).
- App icon / favicon use a fixed warm-dark tile `#1C1916` + off-white `#F2EDE4` mark.
- The accent is never part of the logo. It is for focus, selection, and state in UI.

## Clear space

One mark-width on all sides. No other element inside the clear space.

## Minimum sizes

- Filled mark: **16 px**.
- Stroke mark: **24 px**.
- Wordmark: **16 px** cap height; below that, use the mark alone.
- App icon: **32 px** rendered; source is 512.

## What is not allowed

Gradients, shadows, outlines on a filled mark, recoloring the chamfer separately,
rotating the mark, stretching it, or placing it on a busy background. In monochrome
or inverted form it stays intact.

## Build outputs

`preview.html` renders every asset at 16 / 24 / 32 / 48 / 96 / 512 px on light and
dark. `node scripts/render-app-icon.cjs` renders `purlin-app-icon.svg` into a 512px
`apps/desktop/build/app-icon.png` and a six-size `app-icon.ico` (16–256px) using
short-lived Electron processes for each size. electron-builder uses the ICO for
Windows and the PNG for macOS/Linux; the PNG is also the browser-tab favicon and
the in-app topbar mark.
