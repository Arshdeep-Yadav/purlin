# Diagram → written spec

1. Call `read_board(boardId)` in summary mode.
2. For each frame, in slide order, record: **title**, **element count**,
   **extracted text**, **linked issue ids**, and any **boundary** the boxes draw.
3. Write Markdown sections named after frames. Describe constraints in
   passive, concrete sentences ("Traffic crosses the DMZ at the gateway"),
   not as narration.
4. Add a **Constraints** list at the top and an **Open questions** list at the
   bottom. Never invent constraints the frame does not show.
5. Cite frames as `Frame: <name>` so a human can verify each claim visually.
6. Propose with `create_doc`; link back with `link_entities`. Do not claim the
   doc exists until the tool returns an id.
