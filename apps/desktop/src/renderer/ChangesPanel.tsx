import { useEffect, useState } from 'react';
import type { Activity, Member } from '../shared';
import { isRecord } from './board-attribution';

export type ActivityFilter = 'all' | 'human' | 'agent';

/** IPC already bounds the feed; keep the renderer bounded as a second line of defence. */
export const ACTIVITY_CAP = 100;

export interface ActivityGroup {
  key: string;
  entityType: string;
  entityId: string;
  rows: Activity[];
}


function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function isAgentRow(row: Activity): boolean {
  return row.actor_type === 'agent';
}

/** A member list or a member map keyed by id; neither is mutated. */
export type MemberLookup = readonly unknown[] | ReadonlyMap<string, unknown>;

function memberName(id: string, members?: MemberLookup): string {
  if (!members) return '';
  if (members instanceof Map) {
    const found = members.get(id);
    return isRecord(found) ? text(found.displayName, '') : '';
  }
  if (Array.isArray(members)) {
    for (const raw of members) {
      if (isRecord(raw) && text(raw.id, '') === id) return text(raw.displayName, '');
    }
  }
  return '';
}

/** Agents read as `agent <id>`; local reads as `you`; named humans by displayName, otherwise by id. */
export function actorLabel(row: unknown, members?: MemberLookup): string {
  if (!isRecord(row)) return 'unknown';
  const type = text(row.actor_type, '');
  const id = text(row.actor_id, 'unknown');
  if (type === 'agent') return `agent ${id}`;
  if (!text(row.actor_id, '')) return 'unknown';
  if (id === 'local') return 'you';
  return memberName(id, members) || id;
}

/** Turn command verbs like `issue:update` into a readable sentence fragment. */
export function verbLabel(verb: unknown): string {
  const raw = text(verb, 'changed');
  const action = raw.includes(':') ? (raw.split(':').at(-1) ?? raw) : raw;
  return action.replace(/_/g, ' ').replace(/e$/, 'ed');
}

/** `human` means "not an agent" — unknown actors stay visible in the explainability feed. */
export function filterActivities(rows: readonly unknown[], mode: ActivityFilter): Activity[] {
  if (!Array.isArray(rows)) return [];
  const shown: Activity[] = [];
  for (const row of rows.slice(0, ACTIVITY_CAP)) {
    if (!isRecord(row)) continue;
    const agent = isAgentRow(row as Activity);
    if (mode === 'agent' && !agent) continue;
    if (mode === 'human' && agent) continue;
    shown.push(row as Activity);
  }
  return shown;
}

/** Groups by `entityType:entityId`. The IPC feed is newest-first, and that order is preserved. */
export function groupActivities(rows: readonly unknown[]): ActivityGroup[] {
  if (!Array.isArray(rows)) return [];
  const groups = new Map<string, ActivityGroup>();
  for (const row of rows.slice(0, ACTIVITY_CAP)) {
    if (!isRecord(row)) continue;
    const entityType = text(row.entity_type, 'unknown');
    const entityId = text(row.entity_id, 'unknown');
    const key = `${entityType}:${entityId}`;
    const existing = groups.get(key);
    if (existing) existing.rows.push(row as Activity);
    else groups.set(key, { key, entityType, entityId, rows: [row as Activity] });
  }
  return [...groups.values()];
}

/** Nav item lives with the feature so App.tsx's stable hook surface stays untouched. */
export function ChangesNavButton({ active, onNavigate }: { active: boolean; onNavigate: () => void }) {
  return (
    <button
      data-purlin-id="nav-changes"
      aria-current={active ? 'page' : undefined}
      className={active ? 'nav active' : 'nav'}
      onClick={onNavigate}
    >
      <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-4" /></svg>
      Changes
    </button>
  );
}

export function ChangesPanel({ members: suppliedMembers }: { members?: Member[] }) {
  const [rows, setRows] = useState<Activity[]>([]);
  const [loadedMembers, setLoadedMembers] = useState<Member[]>([]);
  const [mode, setMode] = useState<ActivityFilter>('all');
  // App supplies the members it already loaded; standalone use loads them here.
  const members = suppliedMembers ?? loadedMembers;

  useEffect(() => {
    void window.purlin.activity().then((value) => setRows(value)).catch(() => undefined);
    if (!suppliedMembers) void window.purlin.members().then(setLoadedMembers).catch(() => undefined);
  }, [suppliedMembers]);

  const groups = groupActivities(filterActivities(rows, mode));

  return (
    <section className="changes-panel" aria-label="Changes">
      <div className="page-head">
        <div>
          <h1>Changes</h1>
          <p>Read-only record of what happened and who did it. Nothing here writes.</p>
        </div>
        <label className="changes-filter-label">
          Show
          <select
            data-purlin-id="changes-filter"
            aria-label="Filter changes by actor"
            value={mode}
            onChange={(event) => setMode(event.target.value as ActivityFilter)}
          >
            <option value="all">All changes</option>
            <option value="human">Human</option>
            <option value="agent">Agent</option>
          </select>
        </label>
      </div>
      {groups.length === 0 && <div className="empty"><p>No changes recorded yet.</p><p className="muted">As you and your agents work, every attributed write will appear here.</p></div>}
      <div className="changes-list">
        {groups.map((group) => (
          <section className="changes-group" key={group.key} data-purlin-id={`changes-group-${group.entityId}`}>
            <h2 className="changes-group-title">
              <span className="pill">{group.entityType}</span> {group.entityId}
            </h2>
            {group.rows.map((row, index) => {
              const stamp = typeof row.created_at === 'number' && Number.isFinite(row.created_at)
                ? new Date(row.created_at) : null;
              const valid = stamp && !Number.isNaN(stamp.getTime()) ? stamp : null;
              return (
                <div className="changes-row" key={`${group.key}-${index}`}>
                  <span className="ident">{verbLabel(row.verb)}</span>
                  <span className="muted">{actorLabel(row, members)}</span>
                  {valid && <time dateTime={valid.toISOString()}>{valid.toLocaleTimeString()}</time>}
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </section>
  );
}

