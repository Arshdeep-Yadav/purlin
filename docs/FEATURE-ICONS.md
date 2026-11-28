# Feature icons (candidate library)

**Status: DECIDED — in-product iconography, not a logo system.**

The chosen **chamfered-P mark** remains the only logo (`docs/00` §2). The
remaining candidates from the two exploration sheets are reused as **feature
icons inside the product**. Source sprite:
[`assets/brand/feature-icons.svg`](../assets/brand/feature-icons.svg) (20 `<symbol>`s).
Preview: [`assets/brand/feature-icons.html`](../assets/brand/feature-icons.html).

Reference sheets this replaces as working files:
`assets/brand/candidates.html` (A–H) and `assets/brand/candidates2.html` (1–12).
Their geometry is preserved in the sprite.

---

## 1. Assignment by metaphor — not by checklist

| ID | Form / metaphor | Assigned feature | Why the metaphor fits |
|---|---|---|---|
| **A** | Cantilever — a beam carrying an offset rafter | **Relations / dependencies** | One item carries another; the offset shows direction of support |
| **B** | Joint — beam, post and brace meet | **Conversation / comments** | A meeting point of several members; a thread joins contributors |
| **C** | Span — roof over an overhanging beam | **Cycles** | A bounded span of work with defined ends |
| D | P-beam monogram | *Reserved* | Logo family — do not use as a feature badge |
| **E** | Load path — one beam handed to another | **Sync / handoff** | Load transfers between devices without being duplicated |
| **F** | Rafter crossing a purlin | **Conflicts** | Two values cross at one point; the crossing is the conflict |
| **G** | Bracket with a beam through it | **Settings / roles** | A support that holds configuration in place |
| **H** | Solid tile with an L-cut | **Profile / account** | A personal tile with a distinguishing notch — reads as an avatar slot |
| 1 | Single-chamfer P | *Reserved* | The logo itself |
| **2** | Double-chamfer (beam end) | **Present** | A load reaching an edge → slide boundary / next frame |
| **3** | Rafter-bowl P | **Docs / spec** | A page with a folded/slanted edge |
| **4** | Dovetail bowl | **Decisions** | Two members locked into one joint — a settled choice |
| **5** | Foot notch | **Milestones / archive** | A deliberate end cut in the member |
| 6 | Filled P | *Reserved* | Logo family |
| **7** | Filled dovetail | **Modules / epics** | A chunky structural block made of joined parts |
| **8** | P with a beam through the bowl | **Board / canvas** | The beam runs through the frame — the board is the surface |
| **9** | Beam end with a key in the notch | **AI assistant / chatbot** | A keyed part fitting a scoped slot — an agent with a scoped token |
| **10** | Truss — beam, rafters, king post | **Projects** | The overall load-bearing structure of the work |
| 11 | Offset P | *Reserved* | Weak metaphor; do not force an assignment |
| 12 | P in a tile | *Reserved* | Logo family |

The renderer sidebar and top bar reuse these assignments: Issues `#fi-10`,
Board `#fi-8`, Timeline `#fi-c`, Whiteboards `#fi-2`, Decision queue `#fi-f`,
Agents `#fi-e`, Guide/agent chat `#fi-9`, Meetings `#fi-b`, Profile `#fi-h`,
Settings `#fi-g`. Agents may publish their own icon via `agent_status`.

Reserved candidates stay in the sprite for reference. **Do not assign them to
fill a gap** — that is the arbitrary mapping this table is meant to avoid.

---

## 2. Human-psychology basis for the selection

| Principle | Applied rule |
|---|---|
| **Semantic mapping** (Norman) | Shape resembles function: a joint for conversation, a keyed beam for AI, a crossing for conflict. No icon is chosen because its letter shape is attractive. |
| **Metaphor mapping** (Lakoff & Johnson) | Every active icon is a structural metaphor from the Purlin domain — load, support, span, joint, edge. The product vocabulary stays coherent. |
| **Gestalt similarity / closure** | All icons share one 24-unit grid, 3-unit stroke, square caps/joins and the same slant family, so they read as one set. Counters stay open so the eye completes the form. |
| **Von Restorff (isolation)** | The logo is the only single-chamfer P; feature icons differ in silhouette so no feature competes with identity. Avoid two near-identical candidates in one view. |
| **Hick's law** | Cap the visible vocabulary: 12 active icons, not 20. Reserve the rest. |
| **Fitts's law** | 16px glyph inside a 28×28 hit target; icon buttons use `--r-sm` 6px. |
| **Recognition over recall** | Pair icon + text label on first use and in tooltips; icon-only only after the mapping is learned. |
| **Picture-superiority / dual coding** | The structural image carries meaning; the label reinforces it. Never rely on the icon alone for destructive or ambiguous actions. |
| **Consistency** | `currentColor`, no gradients, no rotation, no color-only meaning — same misuse rules as the logo (`docs/00` §2). |

---

## 3. Usage contract

- Reference from code as `<svg><use href="/icons/feature-icons.svg#fi-b"/></svg>`.
- Set `width`/`height` (16 or 24) and color via `currentColor`.
- `aria-hidden="true"` when adjacent text names the action; otherwise give the
  SVG a descriptive `aria-label`.
- Minimum 16px; use the 24px size in dense rows only when the row is ≥36px.
- Do not recolor per status; status is carried by state icons and labels, not by
  recoloring these glyphs.
- Add a new icon only by adding a candidate metaphor + a psychology reason to
  this table, in the same PR.
