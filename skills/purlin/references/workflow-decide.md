# Workflow: record a decision

```
search("retry policy billing")
log_decision({
  title: "Exponential backoff with jitter for billing webhooks",
  context: "Fixed 30s retries caused a thundering herd in the 2026-11-14 outage.",
  decision: "Retry at 1s, 4s, 16s, 64s with ±20% jitter, max 5 attempts, then dead-letter.",
  alternatives: ["Fixed 30s interval — herd risk", "No retry — unacceptable loss"],
  issue: "PUR-142"
})
```

Rules:

- One decision per record. Two choices → two records.
- `context` is the constraint, not the background story.
- `alternatives` is mandatory. A decision without a rejected option is a preference.
- Superseding: link with `supersedes` and set the old record's status. Never
  delete history.
- Output is attributed to `actor_type='agent'` with a session id; expect it to be
  read by the next agent.
