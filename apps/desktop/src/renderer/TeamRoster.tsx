import type { Member, Presence } from '../shared';
import { heartbeatAgeLabel } from './agentActivity';
import { isRecord } from './board-attribution';
import { STALE_CLAIM_MS } from './inbox';

export { STALE_CLAIM_MS };

export interface RosterEntry {
  id: string;
  kind: 'human' | 'agent';
  name: string;
  detail: string;
  stale: boolean;
  updatedAt: number;
  /** Assigned, non-completed issues. Always 0 for agents. */
  openCount: number;
}

const ROSTER_CAP = 12;


function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

/** Humans first, then agents; each group sorted by name. Bounded to a sidebar strip. */
export function rosterEntries(
  members: readonly unknown[],
  presence: readonly unknown[],
  now: number,
  openCount: Readonly<Record<string, number>> = {},
): RosterEntry[] {
  const at = Number.isFinite(now) ? now : Date.now();
  const seen = new Set<string>();
  const entries: RosterEntry[] = [];

  if (Array.isArray(members)) {
    for (const raw of members) {
      if (!isRecord(raw)) continue;
      const id = text(raw.id, '');
      if (!id || seen.has(`human:${id}`)) continue;
      seen.add(`human:${id}`);
      entries.push({
        id, kind: 'human', name: text(raw.displayName, 'unknown'),
        detail: text(raw.role, 'member'), stale: false, updatedAt: 0,
        openCount: Math.max(0, Number(openCount?.[id]) || 0),
      });
    }
  }

  if (Array.isArray(presence)) {
    for (const raw of presence) {
      if (!isRecord(raw)) continue;
      const id = text(raw.agentId, '');
      if (!id || seen.has(`agent:${id}`)) continue;
      seen.add(`agent:${id}`);
      const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
      const stale = raw.stale === true || at - updatedAt > STALE_CLAIM_MS;
      entries.push({
        id, kind: 'agent', name: text(raw.name, 'unknown'),
        detail: text(raw.state, 'idle'), stale, updatedAt, openCount: 0,
      });
    }
  }

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'human' ? -1 : 1;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
  return entries.slice(0, ROSTER_CAP);
}

/** Humans are listed by role and open work count; only agent rows carry heartbeat state. */
export function TeamRoster({ members, presence, teamLabel, now, openCount }: {
  members: Member[];
  presence: Presence[];
  teamLabel: string;
  now?: number;
  openCount?: Readonly<Record<string, number>>;
}) {
  const entries = rosterEntries(members, presence, now ?? Date.now(), openCount);
  return (
    <div className="team-roster" data-purlin-id="team-roster">
      <div className="team-label" title={teamLabel}>{teamLabel}</div>
      <ul className="roster-list">
        {entries.map((entry) => (
          <li
            key={`${entry.kind}-${entry.id}`}
            className="roster-entry"
            data-purlin-id={entry.kind === 'human' ? `team-member-${entry.id}` : `team-agent-${entry.id}`}
          >
            <span className="roster-name">{entry.name}</span>
            <span className="roster-detail">
              {entry.kind === 'agent' ? `${entry.detail} · ${heartbeatAgeLabel(entry.updatedAt)}` : entry.detail}
            </span>
            {entry.kind === 'human' && <span className="roster-open" title="Open issues assigned">{entry.openCount} open</span>}
            {entry.stale && <span className="pill stale" title="No heartbeat in the last 90 seconds">no heartbeat</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
