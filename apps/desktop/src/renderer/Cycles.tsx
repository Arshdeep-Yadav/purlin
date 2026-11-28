import { useState } from 'react';
import type { Command, Issue } from '@purlin/core';
import { ulid } from '@purlin/core';
import type { Cycle, CycleProgress } from '../shared';
import { dateFromInput, formatDay } from './Timeline';

type Props = {
  cycles: Cycle[];
  progress: Record<string, CycleProgress>;
  issues: Issue[];
  doneStateIds: Set<string>;
  run: (command: Command) => Promise<boolean>;
  refresh: () => void;
  /** Refresh the issue state too; meta-only refresh cannot show bulk commits. */
  refreshAll?: () => void;
  onOpenIssue: (id: string) => void;
};

/** Linear-style cycle planning: one active timebox, visible commitment and progress. */
export function CyclesView({ cycles, progress, issues, doneStateIds, run, refresh, refreshAll, onOpenIssue }: Props) {
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [error, setError] = useState('');
  const active = cycles.find((cycle) => cycle.status === 'active');
  const activeIssues = active ? issues.filter((issue) => issue.cycleId === active.id) : [];

  const create = async () => {
    const startsAt = dateFromInput(start);
    const endsAt = dateFromInput(end);
    if (!name.trim() || startsAt == null || endsAt == null || startsAt >= endsAt) {
      setError('Give the cycle a name and a start before its end date.');
      return;
    }
    setError('');
    const ok = await run({
      type: 'cycle.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { name: name.trim(), startsAt, endsAt },
    });
    if (!ok) return;
    setName(''); setStart(''); setEnd('');
    refresh();
    refreshAll?.();
  };

  const setStatus = async (cycle: Cycle, status: Cycle['status']) => {
    await run({
      type: 'cycle.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id: cycle.id, status },
    });
    refresh();
  };

  const commitOpenIssues = async () => {
    if (!active) return;
    for (const issue of issues) {
      if (issue.cycleId || doneStateIds.has(issue.stateId)) continue;
      await run({
        type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
        input: { id: issue.id, cycleId: active.id, expectedVersion: issue.version },
      });
    }
    refresh();
    refreshAll?.();
  };

  return (
    <div className="cycles-view">
      <div className="page-head">
        <div><h1>Cycles</h1><p>A timeboxed commitment, not just a label. One cycle is active at a time.</p></div>
        <span className="muted">{cycles.length} cycles</span>
      </div>

      <div className="cycle-create">
        <input aria-label="Cycle name" placeholder="Cycle name" value={name} onChange={(event) => setName(event.target.value)} />
        <input aria-label="Cycle start date" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
        <input aria-label="Cycle end date" type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
        <button data-purlin-id="cycle-create" onClick={() => void create()}>New cycle</button>
        {error && <span className="error" role="alert">{error}</span>}
      </div>

      {cycles.map((cycle) => {
        const p = progress[cycle.id] ?? { total: 0, done: 0, estimate: 0 };
        const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
        return (
          <div className="cycle-card" key={cycle.id} data-purlin-id={`cycle-${cycle.id}`}>
            <div className="cycle-card-head">
              <strong>Cycle {cycle.number} · {cycle.name}</strong>
              <span className={`pill ${cycle.status}`}>{cycle.status}</span>
            </div>
            <div className="muted">{formatDay(cycle.startsAt)} → {formatDay(cycle.endsAt)}</div>
            <div className="cycle-progress" role="progressbar" aria-label={`Cycle ${cycle.number} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div style={{ transform: `scaleX(${pct / 100})`, opacity: pct > 0 ? 1 : 0 }} />
            </div>
            <div className="cycle-summary"><strong>{p.done} of {p.total}</strong> done · <strong>{p.estimate}</strong> points committed</div>
            <div className="queue-actions">
              {cycle.status !== 'active' && (
                <button className="ghost" data-purlin-id={`cycle-activate-${cycle.id}`} onClick={() => void setStatus(cycle, 'active')}>Activate</button>
              )}
              {cycle.status === 'active' && (
                <button className="ghost" data-purlin-id={`cycle-complete-${cycle.id}`} onClick={() => void setStatus(cycle, 'completed')}>Complete</button>
              )}
            </div>
          </div>
        );
      })}

      {active && (
        <div className="cycle-commit">
          <h2>Committed in {active.name}</h2>
          <div className="queue-actions">
            <button className="ghost" data-purlin-id="cycle-commit-open" onClick={() => void commitOpenIssues()}>Add open unplanned issues</button>
          </div>
          {activeIssues.map((issue) => (
            <button className="row" key={issue.id} data-purlin-id={`cycle-issue-${issue.id}`} onClick={() => onOpenIssue(issue.id)}>
              <span className="ident">{issue.identifier}</span> {issue.title}
            </button>
          ))}
          {activeIssues.length === 0 && (
            <p className="muted">No issues committed yet. Capture one, or pull existing work in above.</p>
          )}
        </div>
      )}
    </div>
  );
}
