import { useMemo, useState } from 'react';
import { ulid, type Command, type DomainState, type Issue } from '@purlin/core';

export function KanbanView({ state, issues, run, onOpen }: {
  state: DomainState;
  issues: Issue[];
  run: (command: Command) => Promise<boolean>;
  onOpen: (issueId: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const columns = useMemo(() => state.workspace.states
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((status) => ({
      status,
      issues: issues
        .filter((issue) => issue.stateId === status.id)
        .sort((a, b) => a.sortOrder.localeCompare(b.sortOrder)),
    })), [issues, state.workspace.states]);

  const move = (issue: Issue, stateId: string) => {
    if (issue.stateId === stateId) return;
    void run({
      type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id: issue.id, stateId, expectedVersion: issue.version },
    });
  };

  const create = (stateId: string) => {
    const trimmed = title.trim();
    if (!trimmed) { setAdding(null); return; }
    void run({
      type: 'issue.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { title: trimmed, stateId },
    });
    setTitle('');
    setAdding(null);
  };

  return (
    <div className="kanban-view">
      <div className="page-head">
        <div>
          <h1>Board</h1>
          <p>Drag work across states. Every column is real, not a saved query.</p>
        </div>
        <span className="muted">{issues.length} issues</span>
      </div>
      <div className="kanban">
        {columns.map(({ status, issues: columnIssues }) => {
          const points = columnIssues.reduce((sum, issue) => sum + (issue.estimate ?? 0), 0);
          return (
            <section
              key={status.id}
              className={`kanban-column ${over === status.id ? 'drop-target' : ''}`}
              data-purlin-id={`kanban-${status.id}`}
              onDragOver={(event) => { event.preventDefault(); setOver(status.id); }}
              onDragLeave={() => setOver((current) => current === status.id ? null : current)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(null);
                const id = event.dataTransfer.getData('text/purlin-issue');
                const issue = state.issues[id];
                if (issue) move(issue, status.id);
                setDragging(null);
              }}
            >
              <header>
                <span className="dot" style={{ background: status.color }} />
                <strong>{status.name}</strong>
                <span className="count">{columnIssues.length}</span>
                {points > 0 && <span className="kanban-points">{points} pt</span>}
                <button className="ghost" aria-label={`Add issue to ${status.name}`} onClick={() => { setAdding(status.id); setTitle(''); }}>+</button>
              </header>

              {adding === status.id && (
                <div className="kanban-add">
                  <input
                    autoFocus
                    aria-label={`New ${status.name} issue`}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') create(status.id);
                      if (event.key === 'Escape') setAdding(null);
                    }}
                    placeholder="Issue title…"
                  />
                  <button onClick={() => create(status.id)}>Add</button>
                </div>
              )}

              <div className="kanban-cards">
                {columnIssues.map((issue) => {
                  const claim = state.claims[issue.id];
                  return (
                    <article
                      key={issue.id}
                      className={`kanban-card ${dragging === issue.id ? 'dragging' : ''}`}
                      data-purlin-id={`card-${issue.identifier}`}
                      draggable
                      tabIndex={0}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/purlin-issue', issue.id);
                        event.dataTransfer.effectAllowed = 'move';
                        setDragging(issue.id);
                      }}
                      onDragEnd={() => { setDragging(null); setOver(null); }}
                      onClick={() => onOpen(issue.id)}
                      onKeyDown={(event) => { if (event.key === 'Enter') onOpen(issue.id); }}
                    >
                      <div className="kanban-card-top">
                        <span className="ident">{issue.identifier}</span>
                        <span className="priority">P{issue.priority}</span>
                        {issue.estimate != null && <span className="estimate">{issue.estimate}</span>}
                      </div>
                      <div className="kanban-card-title">{issue.title}</div>
                      {(issue.labels.length > 0 || claim) && (
                        <div className="kanban-card-foot">
                          {issue.labels.slice(0, 3).map((label) => <span className="label-chip" key={label}>{label}</span>)}
                          {claim && <span className="claim-badge">{claim.agentId}</span>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
