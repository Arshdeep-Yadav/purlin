# Workflow: triage the inbox

```
workspace_brief
  → list_issues({ state: "backlog", order: "created_at asc", limit: 20 })
  → for each: propose priority + labels + assignee
  → present one batched diff
  → update_issue per item after one approval
```

Rules:

- Priority is numeric: 1 urgent … 4 low. Never pass `"high"`.
- Prefer existing labels; creating a label is a separate visible action.
- Duplicates: propose a `duplicates` relation rather than closing silently.
- Leave ambiguous items unassigned and say why. A wrong assignee is worse than none.
- Do not bulk-write without a diff per issue and a single explicit approval.
