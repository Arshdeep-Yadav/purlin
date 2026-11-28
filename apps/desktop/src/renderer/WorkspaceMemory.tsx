import { useEffect, useState } from 'react';
import { ulid, type Command } from '@purlin/core';
import type { AgentMemory, GuidanceDoc } from '../shared';

type Props = {
  memories: AgentMemory[];
  guidance: GuidanceDoc | null;
  run: (command: Command) => void;
};

export function WorkspaceMemory({ memories, guidance, run }: Props) {
  const [pendingForget, setPendingForget] = useState<string | null>(null);
  const [draft, setDraft] = useState(guidance?.bodyMd ?? '');

  useEffect(() => {
    setDraft(guidance?.bodyMd ?? '');
  }, [guidance?.version]);

  const requestForget = (id: string) => {
    setPendingForget(id);
  };

  const confirmForget = (id: string) => {
    setPendingForget(null);
    run({
      type: 'memory.decide', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id, decision: 'forget' },
    });
  };

  const saveGuidance = () => {
    if (!draft.trim()) return;
    run({
      type: 'guidance.save', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { bodyMd: draft },
    });
  };

  return (
    <section className="memory-panel" data-purlin-id="memory-panel">
      <h2>Workspace memory</h2>
      <p className="muted">Memory never writes by itself. Sources and expiry are shown.</p>
      <div className="memory-list">
        {memories.length === 0 && (
          <p className="muted">No active memories yet. Propose a fact with a source; it only becomes active after you accept it.</p>
        )}
        {memories.map((memory) => (
          <article className="memory-row" key={memory.id} data-purlin-id={`memory-${memory.id}`}>
            <strong>{memory.key}</strong>
            <div className="memory-value">{memory.valueMd}</div>
            <div className="muted">Source · {memory.sourceRef}</div>
            <div className="muted">From · {memory.actorType} {memory.actorId}{memory.sessionId ? ` · ${memory.sessionId}` : ''}</div>
            <div className="muted">Expires · {new Date(memory.expiresAt).toLocaleDateString()}</div>
            {pendingForget === memory.id ? (
              <div className="memory-actions">
                <button data-purlin-id={`memory-confirm-forget-${memory.id}`} onClick={() => confirmForget(memory.id)}>Confirm forget</button>
                <button className="ghost" onClick={() => setPendingForget(null)}>Cancel</button>
              </div>
            ) : (
              <div className="memory-actions">
                <button className="ghost" data-purlin-id={`memory-forget-${memory.id}`} onClick={() => requestForget(memory.id)}>Forget</button>
              </div>
            )}
          </article>
        ))}
      </div>
      <div className="memory-guidance">
        <h3>Standing guidance</h3>
        <p className="muted">Human-authored standing guidance. Saving creates a new version.</p>
        <textarea
          data-purlin-id="memory-guidance-input"
          aria-label="Standing guidance"
          rows={5}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Conventions and settled facts for this workspace…"
        />
        <div className="memory-actions">
          <button data-purlin-id="memory-guidance-save" onClick={saveGuidance} disabled={!draft.trim()}>Save</button>
          {guidance && <span className="muted">Version {guidance.version} · {guidance.authorId}</span>}
        </div>
      </div>
    </section>
  );
}
