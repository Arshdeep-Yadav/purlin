# Frame ↔ slide specification

- One named Excalidraw frame = one slide. Frame name = slide title.
- Order: `presentations.slides_json` when present; otherwise z-order, falling
  back to reading order (y, then x).
- Content aspect ratio: 16:9. Keep a 5% safe margin inside the frame.
- ≤12 nodes per architecture frame; split dense diagrams into multiple frames.
- Frame badges (`1`, `2`, `3`) are visible in edit mode when the frame panel is
  open; never draw your own numbers into the canvas.
- Deep links: `purlin://project/{id}/board` and frame ids survive renames; do
  not put file paths in frame names.
- Deep presentation detail lives in `docs/03-ARCHITECTURE-AND-CODEBASE.md` §6.
