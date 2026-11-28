import type { Claim, Digest, Meeting, Poll, PollVote, Review } from '@purlin/core';
import type {
  AgentActivity, AgentMemory, Approval, ApprovalHistoryEntry, ApprovalLatency,
  Conflict, Cycle, CycleProgress, GuidanceDoc, Member, Presence, Profile, SyncStatus, WorkspaceInfo,
} from '../shared';

/** The narrow slice of `window.purlin` needed to reload renderer metadata. */
export interface MetaApi {
  workspaceInfo(): Promise<WorkspaceInfo>;
  syncStatus(): Promise<SyncStatus>;
  claims?(): Promise<Claim[]>;
  approvals?(): Promise<Approval[]>;
  conflicts?(): Promise<Conflict[]>;
  presence?(): Promise<Presence[]>;
  members?(): Promise<Member[]>;
  polls?(): Promise<Poll[]>;
  votes?(): Promise<PollVote[]>;
  reviews?(): Promise<Review[]>;
  meetings?(): Promise<Meeting[]>;
  profile?(): Promise<Profile>;
  approvalHistory?(): Promise<ApprovalHistoryEntry[]>;
  cycles?(): Promise<Cycle[]>;
  approvalLatency?(): Promise<ApprovalLatency>;
  digests?(): Promise<Digest[]>;
  agentActivity?(): Promise<AgentActivity[]>;
  memories?(): Promise<AgentMemory[]>;
  guidance?(): Promise<GuidanceDoc | null>;
  cycleProgress?(id: string): Promise<CycleProgress>;
}

/**
 * All metadata is keyed by name. Fields that a caller should leave untouched on
 * failure (`pending`, `sync`, `claims`, `profile`, `cycleProgress`) are optional;
 * the remaining fields carry the same empty-value fallbacks as the old caller.
 */
export interface WorkspaceMetaSnapshot {
  pending?: number;
  sync?: SyncStatus;
  claims?: Claim[];
  approvals: Approval[];
  conflicts: Conflict[];
  presence: Presence[];
  members: Member[];
  polls: Poll[];
  votes: PollVote[];
  reviews: Review[];
  meetings: Meeting[];
  profile?: Profile;
  approvalHistory: ApprovalHistoryEntry[];
  cycles: Cycle[];
  approvalLatency: ApprovalLatency | null;
  digests: Digest[];
  agentActivity: AgentActivity[];
  memories: AgentMemory[];
  guidance: GuidanceDoc | null;
  cycleProgress?: Record<string, CycleProgress>;
  /** Number of individual calls that failed; at most one toast is emitted by the caller. */
  rejected: number;
}

/**
 * Runs one named request and writes straight into its snapshot field. Both a
 * rejected promise, a synchronous throw and a throwing writer are contained, so
 * the caller never needs a catch and one failure never blanks other fields.
 */
function settle<T>(run: (() => Promise<T> | undefined) | undefined, write: (value: T) => void, fail: () => void): Promise<void> {
  if (!run) return Promise.resolve();
  let promise: Promise<T> | undefined;
  try {
    promise = run();
  } catch {
    fail();
    return Promise.resolve();
  }
  if (!promise || typeof promise.then !== 'function') return Promise.resolve();
  return promise.then(
    (value) => {
      try { write(value); } catch { fail(); }
    },
    () => fail(),
  );
}

/**
 * Concurrent workspace metadata reload with named results (no positional array
 * binding) and per-call fallbacks. Never rejects. The document-visibility gate
 * and the 8s poll stay in App.tsx: component lifecycle, not data access.
 */
export async function loadMeta(api: MetaApi): Promise<WorkspaceMetaSnapshot> {
  const snapshot: WorkspaceMetaSnapshot = {
    approvals: [], conflicts: [], presence: [], members: [], polls: [], votes: [],
    reviews: [], meetings: [], approvalHistory: [], cycles: [], approvalLatency: null,
    digests: [], agentActivity: [], memories: [], guidance: null, rejected: 0,
  };
  let failed = 0;
  const fail = () => { failed += 1; };
  const task = <T,>(run: (() => Promise<T> | undefined) | undefined, write: (value: T) => void) =>
    settle(run, write, fail);

  // Every request starts here; each one writes only its own named field.
  const tasks: Promise<void>[] = [
    task(() => api.workspaceInfo(), (value) => { snapshot.pending = value.pending; }),
    task(() => api.syncStatus(), (value) => { snapshot.sync = value; }),
    task(() => api.claims?.(), (value) => { snapshot.claims = value; }),
    task(() => api.approvals?.(), (value) => { snapshot.approvals = value; }),
    task(() => api.conflicts?.(), (value) => { snapshot.conflicts = value; }),
    task(() => api.presence?.(), (value) => { snapshot.presence = value; }),
    task(() => api.members?.(), (value) => { snapshot.members = value; }),
    task(() => api.polls?.(), (value) => { snapshot.polls = value; }),
    task(() => api.votes?.(), (value) => { snapshot.votes = value; }),
    task(() => api.reviews?.(), (value) => { snapshot.reviews = value; }),
    task(() => api.meetings?.(), (value) => { snapshot.meetings = value; }),
    task(() => api.profile?.(), (value) => { snapshot.profile = value; }),
    task(() => api.approvalHistory?.(), (value) => { snapshot.approvalHistory = value; }),
    task(() => api.cycles?.(), (cycles) => {
      snapshot.cycles = cycles;
      const progress: Record<string, CycleProgress> = {};
      snapshot.cycleProgress = progress;
      for (const entry of cycles) {
        cycleTasks.push(task(() => api.cycleProgress?.(entry.id), (value) => {
          if (value) progress[entry.id] = value;
        }));
      }
    }),
    task(() => api.approvalLatency?.(), (value) => { snapshot.approvalLatency = value; }),
    task(() => api.digests?.(), (value) => { snapshot.digests = value; }),
    task(() => api.agentActivity?.(), (value) => { snapshot.agentActivity = value; }),
    task(() => api.memories?.(), (value) => { snapshot.memories = value; }),
    task(() => api.guidance?.(), (value) => { snapshot.guidance = value; }),
  ];

  // Cycle progress depends on the named cycle ids, so its fan-out is queued by
  // the cycles writer above and awaited after the first batch settles.
  const cycleTasks: Promise<void>[] = [];
  await Promise.allSettled(tasks);
  await Promise.allSettled(cycleTasks);
  snapshot.rejected = failed;
  return snapshot;
}
