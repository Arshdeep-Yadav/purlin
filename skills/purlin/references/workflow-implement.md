# Workflow: implement a ticket

```
workspace_brief
  → get_issue("PUR-142", include: ["comments","relations","artifacts"])
  → read_board(frame) if artifacts includes one
  → search("<topic> decision")      # avoid re-deciding settled things
  --- implement + test ---
  → add_comment("Changed X. Tests: <cmd> (N pass). Commit: <sha>.")
  → update_issue(state: "In Review")  # only if the workflow asks for it
```

Rules:

- Missing acceptance criteria: propose them with `update_issue` and wait. Do not
  invent "done" criteria silently.
- Ticket contradicts a decision: stop and report both with ids.
- Evidence, not narrative. Three lines is usually enough.
- Do not move to a completed state unless the user's workflow says so.
- Discovered work: propose a new issue with `discovered_from`, don't expand scope.
- Handoff: one canonical record. If Cairn is configured, prefer `memory_handoff`
  with the Purlin identifier in `files` or the body — not two competing records.
- Verify with `scripts/verify-handoff.py` before declaring done.
