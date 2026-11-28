import { useEffect, useState } from 'react';
import { ulid, type Command, type Issue } from '@purlin/core';
import type { AiAction, AiResult, AiStatus } from '../shared';
import { safePropose } from './safePropose';

type Proposal =
  | { kind: 'create_issues'; items: Array<{ title: string; description?: string }> }
  | { kind: 'update_issue'; patch: { description?: string } }
  | { kind: 'text' };

const ACTIONS: Array<{ action: AiAction; label: string }> = [
  { action: 'draftAcceptanceCriteria', label: 'Draft acceptance criteria' },
  { action: 'improveDescription', label: 'Improve description' },
  { action: 'splitIntoSubIssues', label: 'Split into sub-issues' },
  { action: 'summarize', label: 'Summarize issue' },
];

export function AiPanel({ issue, run, onEgress }: {
  issue: Issue;
  run: (command: Command) => Promise<boolean>;
  onEgress: (active: boolean) => void;
}) {
  const [status, setStatus] = useState<AiStatus[]>([]);
  const [result, setResult] = useState<AiResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void window.purlin.aiStatus().then(setStatus);
  }, []);

  const propose = async (action: AiAction) => {
    setBusy(true);
    setFailure(null);
    setResult(null);
    try {
      const outcome = await safePropose(() => window.purlin.aiPropose(action, [{
        type: 'issue',
        id: issue.identifier,
        text: `${issue.title}\n\n${issue.description}`,
        // Main classifies from the ref type/id; this label is never authoritative.
        sensitivity: 'S0',
      }]));
      if (!outcome.ok) {
        setFailure(outcome.error);
        return;
      }
      const ai = outcome.value;
      setResult(ai);
      if (ai.egress) onEgress(true);
    } finally {
      setBusy(false);
      onEgress(false);
    }
  };

  const confirm = () => {
    if (!result) return;
    const proposal = result.proposal as Proposal;
    if (proposal.kind === 'update_issue' && proposal.patch.description !== undefined) {
      void run({
        type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
        input: { id: issue.id, description: proposal.patch.description, expectedVersion: issue.version },
      });
    } else if (proposal.kind === 'create_issues') {
      for (const item of proposal.items) {
        void run({
          type: 'issue.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
          input: { title: item.title, description: item.description, parentId: issue.id },
        });
      }
    }
    setResult(null);
  };

  const providerLabel = result ? status.find((item) => item.id === result.providerId)?.label ?? result.providerId : null;

  return (
    <section className="ai-panel">
      <div className="ai-head">Assistant <span className="muted">proposal only</span></div>
      <div className="ai-actions">
        {ACTIONS.map((item) => (
          <button key={item.action} className="ghost" disabled={busy} onClick={() => void propose(item.action)}>{item.label}</button>
        ))}
      </div>
      {busy && <div className="ai-status">Working locally…</div>}
      {failure && <div className="ai-error" role="alert">{failure}</div>}
      {result && (
        <div className="proposal">
          <div className="muted">
            {providerLabel} · {result.model}
            {result.redactions > 0 ? ` · ${result.redactions} redacted (${result.redactionKinds.join(', ')})` : ''}
          </div>
          <pre>{result.text}</pre>
          {(result.proposal as Proposal).kind !== 'text' && <button onClick={confirm}>Apply proposal</button>}
        </div>
      )}
    </section>
  );
}
