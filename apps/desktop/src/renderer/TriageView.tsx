import { useState } from 'react';
import { ulid, type Command, type Issue } from '@purlin/core';

type TriageAction = { id: string; action: 'accept' | 'decline' | 'snooze' | 'duplicate'; targetId?: string };

export function TriageView({ issues, candidates, run }: {
  issues: Issue[];
  candidates: Issue[];
  run: (command: Command) => Promise<boolean>;
}) {
  const [targets, setTargets] = useState<Record<string, string>>({});
  const act = (input: TriageAction) => {
    void run({ type: 'issue.triage', commandId: ulid(), actor: { type: 'user', id: 'local' }, input });
  };

  return (
    <div className="queue-view triage-view">
      <div className="page-head">
        <div><h1>Triage</h1><p>Incoming work. Accept it, decline it, snooze it, or mark it a duplicate.</p></div>
        <span className="muted">{issues.length} waiting</span>
      </div>
      {issues.map((issue) => (
        <div className="queue-row triage-row" key={issue.id} data-purlin-id={`triage-${issue.id}`}>
          <div>
            <span className="ident">{issue.identifier}</span>
            <strong> {issue.title}</strong>
            <div className="triage-target">
              <select
                aria-label={`Duplicate target for ${issue.identifier}`}
                data-purlin-id={`triage-target-${issue.id}`}
                value={targets[issue.id] ?? ''}
                onChange={(event) => setTargets((current) => ({ ...current, [issue.id]: event.target.value }))}
              >
                <option value="">Duplicate of…</option>
                {candidates.filter((candidate) => candidate.id !== issue.id).slice(0, 200).map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>{candidate.identifier} · {candidate.title}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="queue-actions">
            <button data-purlin-id={`triage-accept-${issue.id}`} onClick={() => act({ id: issue.id, action: 'accept' })}>Accept</button>
            <button className="ghost" data-purlin-id={`triage-decline-${issue.id}`} onClick={() => act({ id: issue.id, action: 'decline' })}>Decline</button>
            <button className="ghost" data-purlin-id={`triage-snooze-${issue.id}`} onClick={() => act({ id: issue.id, action: 'snooze' })}>Snooze</button>
            <button className="ghost" data-purlin-id={`triage-duplicate-${issue.id}`} disabled={!targets[issue.id]}
              onClick={() => act({ id: issue.id, action: 'duplicate', targetId: targets[issue.id] })}>Duplicate</button>
          </div>
        </div>
      ))}
      {issues.length === 0 && <div className="empty"><p>Nothing to triage right now.</p><p className="muted">New work from teammates and agents lands here first.</p></div>}
    </div>
  );
}
