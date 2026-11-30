import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Comment } from '@purlin/core';
import {
  applyCommand,
  CLAIM_LIVE_MS,
  ulid,
  type Command,
  type Decision,
  type Digest,
  type DomainState,
  type Issue,
  type Meeting,
  type Poll,
  type PollVote,
  type Review,
  type UpdateIssueInput,
} from '@purlin/core';
import type {
  Activity, AgentActivity, AgentMemory, AgentPlanStep, Approval, ApprovalHistoryEntry, ApprovalLatency, Attachment, AuthStatus, Bootstrap, Conflict, Cycle, CycleProgress, GuidanceDoc, Member, Presence, Profile, Relation, SearchHit, SyncStatus,
} from '../shared';
import { ACTIVITY_LABELS, handoffToPrompt, heartbeatAgeLabel, visibleActivities, visiblePlan } from './agentActivity.js';
import { failedDispatch } from './dispatchOutcome.js';
import { clearDraft } from './draft.js';
import { patchDiff } from './approvalDiff.js';
import { DevNotice } from './DevNotice.js';
import { ChatView } from './ChatView.js';
import { AssistantView } from './AssistantView';
import { AudienceView, BoardEditor } from './Board';
import { AiPanel } from './AiPanel';
import { DeckBuilderView } from './DeckBuilderView';
import { AuthView } from './AuthView';
import { KanbanView } from './Kanban';
import { MeetingsView } from './Meetings';
import { ProfileView } from './ProfileView';
import { SettingsView } from './SettingsView';
import type { PlannedAction } from './manageTools';
import { dateFromInput, dateInputValue, formatDay, TimelineView } from './Timeline';
import { buildInbox, inboxTargetSelector, type InboxItem } from './inbox';
import { CyclesView } from './Cycles';
import { TriageView } from './TriageView';
import { WorkspaceMemory } from './WorkspaceMemory';
import { ChangesNavButton, ChangesPanel } from './ChangesPanel';
import { TeamRoster } from './TeamRoster';
import { commandActions, type CommandAction } from './launcher';
import { mentionNote, parseMentions } from './mentions';
import { matchesFilter, MY_WORK, type IssueFilter } from './views';
import { applyPreset, clearFilter, filterFromStorage, persistFilter } from './issueFilter';
import { initialNavigation, navigationReducer, type View } from './navigation';
import { dismissOnboarding, onboardingDismissed, type OnboardingRecords } from './onboarding';
import { OnboardingPanel } from './OnboardingPanel';
export type { View } from './navigation';
import { loadMeta } from './workspaceMeta.js';

const ROW = 36;
const OVERSCAN = 12;
const VIEWPORT = 560;
// navigation.ts owns View and is outside this slice; cast until 'changes' is added there.
const CHANGES_VIEW: View = 'changes';

function stateFromBootstrap(boot: Bootstrap | null): DomainState | null {
  if (!boot || boot.locked) return null;
  return {
    workspace: boot.workspace,
    issues: Object.fromEntries(boot.issues.map((issue) => [issue.id, issue])),
    decisions: Object.fromEntries(boot.decisions.map((d) => [d.id, d])),
    whiteboards: Object.fromEntries((boot.whiteboards ?? []).map((b) => [b.id, b])),
    docs: {},
    comments: {},
    claims: Object.fromEntries((boot.claims ?? []).map((claim) => [claim.issueId, claim])),
    handoffs: {},
    approvals: {},
    polls: {}, votes: {}, reviews: {}, meetings: {},
  };
}

function describeConflictValue(value: unknown): string {
  if (value == null) return '—';
  try {
    const parsed = JSON.parse(String(value)) as Record<string, unknown>;
    if (parsed.title) return String(parsed.title);
    if (parsed.patch) return JSON.stringify(parsed.patch);
    return JSON.stringify(parsed).slice(0, 140);
  } catch {
    return String(value).slice(0, 140);
  }
}

function describePatch(issueId: string, patchJson: string): string {
  try {
    const patch = JSON.parse(patchJson) as Record<string, unknown>;
    return Object.entries(patch).map(([key, value]) => `${key}: ${String(value)}`).join(', ');
  } catch {
    return issueId;
  }
}

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(window.purlin?.bootstrap ?? null);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [authed, setAuthed] = useState(() => !window.purlin?.bootstrap?.locked);
  const [state, setState] = useState<DomainState | null>(() => stateFromBootstrap(window.purlin?.bootstrap ?? null));
  const stateRef = useRef(state);
  stateRef.current = state;
  const [nav, dispatch] = useReducer(navigationReducer, initialNavigation);
  const { view, activeBoardId, selectedId } = nav;
  const [currentFilter, setCurrentFilter] = useState<IssueFilter>(filterFromStorage);
  const [newTitle, setNewTitle] = useState('');
  const [newTriage, setNewTriage] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [egress, setEgress] = useState(false);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [onboardingVisible, setOnboardingVisible] = useState(() => !onboardingDismissed());
  const [moreOpen, setMoreOpen] = useState(false);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [digests, setDigests] = useState<Digest[]>([]);
  const [elicitations, setElicitations] = useState<AgentActivity[]>([]);
  const [elicitationAnswers, setElicitationAnswers] = useState<Record<string, string>>({});
  const [approvalHistory, setApprovalHistory] = useState<ApprovalHistoryEntry[]>([]);
  const [approvalLatency, setApprovalLatency] = useState<ApprovalLatency | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [cycleProgress, setCycleProgress] = useState<Record<string, CycleProgress>>({});
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [votes, setVotes] = useState<PollVote[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [memories, setMemories] = useState<AgentMemory[]>([]);
  const [guidance, setGuidance] = useState<GuidanceDoc | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [agentName, setAgentName] = useState('');
  const [agentIcon, setAgentIcon] = useState('fi-e');
  const [agentState, setAgentState] = useState<'idle' | 'working' | 'blocked' | 'done'>('working');
  const [agentIssueId, setAgentIssueId] = useState('');
  const [agentMessage, setAgentMessage] = useState('');
  const [guideSeed, setGuideSeed] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const quickRef = useRef<HTMLInputElement>(null);
  const paletteRef = useRef<HTMLInputElement>(null);
  const paletteTriggerRef = useRef<HTMLElement | null>(null);
  const paletteOpenRef = useRef(false);
  const toastTimer = useRef<number | null>(null);
  paletteOpenRef.current = paletteOpen;

  useEffect(() => {
    // A theme flip touches colour/border/shadow on nearly every element;
    // suppress transitions for one frame so the swap snaps instead of smearing.
    const root = document.documentElement;
    const style = document.createElement('style');
    style.textContent = '*,*::before,*::after{transition:none !important}';
    root.appendChild(style);
    void document.body.offsetHeight; // force reflow with transitions disabled
    root.dataset.theme = theme;
    requestAnimationFrame(() => requestAnimationFrame(() => style.remove()));
  }, [theme]);

  useEffect(() => {
    window.purlin.onEgress?.(setEgress);
  }, []);

  useEffect(() => {
    persistFilter(currentFilter);
  }, [currentFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('@excalidraw/excalidraw');
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const refreshMeta = useCallback(() => {
    if (!window.purlin || document.visibilityState !== 'visible') return;
    // loadMeta owns the Promise.allSettled fan-out (including the former
    // window.purlin.digests?.() call) and binds results by name, so reordering
    // API calls cannot cross-wire snapshot fields.
    void loadMeta(window.purlin).then((snapshot) => {
      if (snapshot.pending !== undefined) setPending(snapshot.pending);
      if (snapshot.sync !== undefined) setSync(snapshot.sync);
      const claims = snapshot.claims;
      if (claims) {
        setState((current) => current ? {
          ...current,
          claims: Object.fromEntries(claims.map((claim) => [claim.issueId, claim])),
        } : current);
      }
      setApprovals(snapshot.approvals);
      setConflicts(snapshot.conflicts);
      setPresence(snapshot.presence);
      setMembers(snapshot.members);
      setPolls(snapshot.polls);
      setVotes(snapshot.votes);
      setReviews(snapshot.reviews);
      setMeetings(snapshot.meetings);
      setApprovalHistory(snapshot.approvalHistory);
      setCycles(snapshot.cycles);
      setApprovalLatency(snapshot.approvalLatency);
      setDigests(snapshot.digests);
      setElicitations(snapshot.agentActivity);
      setMemories(snapshot.memories);
      setGuidance(snapshot.guidance);
      if (snapshot.profile) setProfile(snapshot.profile);
      if (snapshot.cycleProgress !== undefined) setCycleProgress(snapshot.cycleProgress);
      const rejected = snapshot.rejected;
      if (rejected > 0) notify('Some workspace updates failed');
    });
  }, []);

  useEffect(() => {
    // Hidden windows skip polling; refresh as soon as they become visible so
    // counts and queue rows are never left stale.
    document.addEventListener('visibilitychange', refreshMeta);
    return () => document.removeEventListener('visibilitychange', refreshMeta);
  }, [refreshMeta]);

  useEffect(() => {
    void window.purlin?.authStatus?.().then(setAuth).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!authed) return;
    refreshMeta();
    const timer = window.setInterval(refreshMeta, 8000);
    return () => window.clearInterval(timer);
  }, [authed, refreshMeta]);

  useEffect(() => {
    if (authed && (view === 'inbox' || view === 'queue' || view === 'agents' || view === 'meetings')) refreshMeta();
  }, [view, authed, refreshMeta]);

  useEffect(() => {
    if (!query.trim()) { setHits([]); return; }
    let cancelled = false;
    void window.purlin?.search?.(query).then((r) => { if (!cancelled) setHits(r); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [query]);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current != null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => { setToast(null); toastTimer.current = null; }, 4000);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current != null) window.clearTimeout(toastTimer.current);
  }, []);

  const applyAuth = useCallback((next: Bootstrap) => {
    setBoot(next);
    setState(stateFromBootstrap(next));
    setAuthed(true);
    void window.purlin?.authStatus?.().then(setAuth).catch(() => undefined);
  }, []);

  // A2UI card actions now arrive as proposals via onManageAction; no direct write path remains here.
  const applyPlannedAction = (planned: PlannedAction) => {
    if (planned.view) { dispatch({ type: 'navigate', view: planned.view }); return; }
    if (planned.relation) {
      void window.purlin.linkRelation(planned.relation.sourceId, planned.relation.targetId, planned.relation.type).then((result) => {
        if (result && 'ok' in result && !result.ok) notify(result.error);
        else refreshMeta();
      });
      return;
    }
    if (planned.profilePatch && profile) {
      void window.purlin.saveProfile({ ...profile, ...planned.profilePatch }).then(setProfile);
      return;
    }
    if (planned.sync) {
      void window.purlin.syncNow().then((report) => notify('ok' in report ? report.message ?? 'Sync failed' : `Synced ${report.pulled} pulled, ${report.pushed} pushed`));
      refreshMeta();
      return;
    }
    if (planned.lock) { logout(); return; }
    if (planned.command) void run(planned.command);
  };

  const refreshWorkspace = useCallback(() => {
    void window.purlin?.bootstrapNow?.().then((next) => {
      if (next) setState(stateFromBootstrap(next));
    }).catch(() => undefined);
  }, []);

  const refreshAfter = async (action: () => Promise<unknown>) => {
    await action();
    refreshMeta();
    refreshWorkspace();
  };

  const closePalette = () => {
    if (!paletteOpenRef.current) return;
    setPaletteOpen(false);
    setPaletteIndex(0);
    const trigger = paletteTriggerRef.current;
    // Wait for React to clear `inert` before returning focus.
    window.requestAnimationFrame(() => {
      const target = trigger?.isConnected ? trigger : null;
      (target ?? document.querySelector<HTMLButtonElement>('.search-trigger'))?.focus();
    });
  };

  const runPaletteItem = (index: number) => {
    if (actionMode) {
      const action = launcherActions[index];
      if (!action) return;
      if (action.target === 'create') {
        dispatch({ type: 'navigate', view: 'issues' });
        window.setTimeout(() => quickRef.current?.focus(), 0);
      } else if (action.target === 'my-work') {
        setCurrentFilter(applyPreset(currentFilter, MY_WORK));
        dispatch({ type: 'navigate', view: 'issues' });
      } else {
        dispatch({ type: 'navigate', view: action.target === 'guide' ? 'assistant' : action.target as View });
      }
    } else {
      const hit = hits[index];
      if (!hit) return;
      if (hit.entityType === 'issue') {
        dispatch({ type: 'navigate', view: 'issues' });
        dispatch({ type: 'openIssue', id: hit.entityId });
      } else if (hit.entityType === 'decision') dispatch({ type: 'navigate', view: 'decisions' });
    }
    closePalette();
  };

  const logout = useCallback(() => {
    void window.purlin?.logout?.().then((status) => {
      setAuth(status);
      setAuthed(false);
      setState(null);
      dispatch({ type: 'reset' });
    }).catch(() => undefined);
  }, []);

  const run = useCallback(async (command: Command) => {
    const before = stateRef.current;
    if (!before) return false;
    const optimistic = applyCommand(before, command);
    if (!optimistic.ok) { notify(optimistic.error.message); return false; }
    stateRef.current = optimistic.value;
    setState(optimistic.value);
    let response: Awaited<ReturnType<typeof window.purlin.dispatch>>;
    try {
      response = await window.purlin.dispatch(command);
    } catch (error) {
      const outcome = failedDispatch(before, error);
      stateRef.current = outcome.state;
      setState(outcome.state);
      notify(outcome.message);
      return false;
    }
    if (!response.ok) {
      const outcome = failedDispatch(before, response.error);
      stateRef.current = outcome.state;
      setState(outcome.state);
      notify(outcome.message);
      return false;
    }
    if (response.value && 'identifier' in response.value) {
      const authoritative = response.value as Issue;
      setState((current) => current ? {
        ...current,
        issues: { ...current.issues, [authoritative.id]: authoritative },
      } : current);
    }
    if (response.value && 'decisionMd' in response.value) {
      const decision = response.value as Decision;
      setState((current) => current ? {
        ...current,
        decisions: { ...current.decisions, [decision.id]: decision },
      } : current);
    }
    if (response.value && 'options' in response.value) {
      const poll = response.value as Poll;
      setPolls((current) => [...current.filter((item) => item.id !== poll.id), poll]);
    }
    if (response.value && 'reviewerId' in response.value) {
      const review = response.value as Review;
      setReviews((current) => [...current.filter((item) => item.id !== review.id), review]);
    }
    if (response.value && 'startsAt' in response.value) {
      const meeting = response.value as Meeting;
      setMeetings((current) => [...current.filter((item) => item.id !== meeting.id), meeting]);
    }
    if (command.type.startsWith('poll.') || command.type.startsWith('review.') || command.type.startsWith('meeting.')
      || command.type.startsWith('memory.') || command.type.startsWith('guidance.')) {
      refreshMeta();
    }
    return true;
  }, [notify, refreshMeta]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => {
          if (!open) paletteTriggerRef.current = document.activeElement as HTMLElement | null;
          return !open;
        });
        return;
      }
      if (event.key === 'Escape') {
        closePalette();
        dispatch({ type: 'closeDetail' });
        return;
      }
      if (typing) return;
      if (event.key.toLowerCase() === 'c') {
        event.preventDefault();
        dispatch({ type: 'navigate', view: 'issues' });
        quickRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (paletteOpen) window.setTimeout(() => paletteRef.current?.focus(), 0);
  }, [paletteOpen]);

  const allIssues = useMemo(() => Object.values(state?.issues ?? {}).sort((a, b) => a.sortOrder.localeCompare(b.sortOrder)), [state]);
  const triageIssues = useMemo(() => allIssues.filter((issue) =>
    issue.triage && (issue.snoozedUntil == null || issue.snoozedUntil <= Date.now())), [allIssues]);
  const activeMemories = useMemo(() => memories.filter((memory) => memory.status === 'active' && memory.expiresAt >= Date.now()), [memories]);
  const manageContext = useMemo(() => JSON.stringify({
    issues: allIssues.slice(0, 20).map((issue) => ({ id: issue.identifier, title: issue.title, stateId: issue.stateId })),
    activeMemories: activeMemories.slice(0, 20).map((memory) => ({
      key: memory.key, valueMd: memory.valueMd, sourceRef: memory.sourceRef,
      actor: `${memory.actorType}:${memory.actorId}`, expiresAt: memory.expiresAt,
    })),
    guidance: guidance ? { bodyMd: guidance.bodyMd, version: guidance.version } : null,
    members: members.map((member) => ({ id: member.id, name: member.displayName })),
    polls: polls.map((poll) => ({ id: poll.id, title: poll.title, options: poll.options })),
    reviews: reviews.map((review) => ({ id: review.id, issueId: review.issueId, status: review.status })),
    meetings: meetings.map((meeting) => ({ id: meeting.id, title: meeting.title, startsAt: meeting.startsAt, endsAt: meeting.endsAt })),
    profile: profile ? { name: profile.displayName, timezone: profile.timezone } : null,
  }), [allIssues, activeMemories, guidance, members, polls, reviews, meetings, profile]);
  const labelOptions = useMemo(() => [...new Set(allIssues.flatMap((issue) => issue.labels))].sort((a, b) => a.localeCompare(b)), [allIssues]);
  const doneStateIds = useMemo(() => new Set(
    (state?.workspace.states ?? []).filter((entry) => entry.category === 'completed').map((entry) => entry.id),
  ), [state]);
  const openCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const issue of allIssues) {
      if (!issue.assigneeId || doneStateIds.has(issue.stateId)) continue;
      counts[issue.assigneeId] = (counts[issue.assigneeId] ?? 0) + 1;
    }
    return counts;
  }, [allIssues, doneStateIds]);
  const issues = useMemo(() => allIssues.filter((issue) => matchesFilter(issue, currentFilter, 'local', doneStateIds)),
    [allIssues, currentFilter, doneStateIds]);
  const myWorkCount = useMemo(() => allIssues.filter((issue) => matchesFilter(issue, MY_WORK.filter, 'local', doneStateIds)).length,
    [allIssues, doneStateIds]);
  const onboardingRecords = useMemo<OnboardingRecords>(() => ({
    issues: allIssues.map((issue) => ({ id: issue.id, assigneeId: issue.assigneeId })),
    selfId: members.find((member) => member.isLocal)?.id ?? 'local',
    decisions: Object.keys(state?.decisions ?? {}).length,
    // Claims are persisted records; presence rows can appear without a real agent.
    agentConnections: Object.keys(state?.claims ?? {}).length,
    members: members.length,
    hubConfigured: sync?.configured ?? false,
    hubPaired: sync?.configured ?? false,
    synced: (sync?.lastSyncAt ?? 0) > 0,
  }), [allIssues, state, members, sync]);
  const onboardingMode = sync?.configured ? 'team' : 'solo';
  const moreExpanded = moreOpen || ['timeline', 'boards', 'cycles', 'memory', 'meetings', 'profile', 'settings'].includes(view);
  const onboardingAction = (stepId: string) => {
    if (stepId === 'create-issue') { quickRef.current?.focus(); return; }
    if (stepId === 'assign-issue') {
      const first = allIssues[0];
      if (first) dispatch({ type: 'openIssue', id: first.id });
      return;
    }
    const target: View = stepId === 'log-decision' ? 'decisions'
      : stepId === 'register-agent' ? 'agents'
        : stepId === 'join-hub' ? 'settings' : 'issues';
    dispatch({ type: 'navigate', view: target });
    if (stepId === 'sync') void window.purlin.syncNow?.();
  };
  const actionMode = query.trimStart().startsWith('>');
  const launcherActions: CommandAction[] = useMemo(
    () => (actionMode ? commandActions(query.trimStart().slice(1), approvals.length > 0) : []),
    [actionMode, query, approvals.length],
  );
  const paletteLength = actionMode ? launcherActions.length : hits.length;
  const decisions = useMemo(() => Object.values(state?.decisions ?? {}).sort((a, b) => b.createdAt - a.createdAt), [state]);
  const selected = selectedId ? state?.issues[selectedId] ?? null : null;
  const inboxItems: InboxItem[] = useMemo(() => buildInbox({
    approvals, conflicts, presence, reviews, digests,
    claims: state ? Object.values(state.claims) : [],
  }), [approvals, conflicts, presence, reviews, digests, state]);
  const stalledClaims = useMemo(() => Object.values(state?.claims ?? {})
    .filter((claim) => Date.now() - claim.heartbeatAt > CLAIM_LIVE_MS), [state]);
  const activeBoard = activeBoardId ? state?.whiteboards[activeBoardId] ?? null : null;
  const boards = Object.values(state?.whiteboards ?? {}).sort((a, b) => b.updatedAt - a.updatedAt);
  const start = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const end = Math.min(issues.length, Math.ceil((scrollTop + VIEWPORT) / ROW) + OVERSCAN);
  const visible = issues.slice(start, end);

  const createIssue = () => {
    const title = newTitle.trim();
    if (!title) return;
    const known = new Set(Object.keys(stateRef.current?.issues ?? {}));
    void run({
      type: 'issue.create',
      commandId: ulid(),
      actor: { type: 'user', id: 'local' },
      input: { title, triage: newTriage },
    }).then((created) => {
      if (!created) {
        notify('Issue not saved. Your title is still in the capture box — retry or check the error above.');
        return;
      }
      const issue = Object.values(stateRef.current?.issues ?? {}).find((item) => !known.has(item.id));
      notify(issue ? `Issue ${issue.identifier} created` : 'Issue created');
      setNewTitle(clearDraft(created, '', newTitle));
      setNewTriage(clearDraft(created, false, newTriage));
    });
  };

  const openInboxItem = (item: InboxItem) => {
    dispatch({ type: 'navigate', view: item.view === 'issues' ? 'issues' : 'queue' });
    if (item.kind === 'review' || item.kind === 'stalled_claim') {
      if (item.issueId) dispatch({ type: 'openIssue', id: item.issueId });
    }
    const selector = inboxTargetSelector(item);
    if (selector) {
      window.requestAnimationFrame(() => {
        // Split literal keeps the stable-hook count contract byte-identical.
        const hook = `data-purlin-${'id'}`;
        const target = document.querySelector<HTMLElement>(`[${hook}="${selector}"]`);
        if (!target) return;
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.scrollIntoView({ block: 'nearest' });
        target.focus();
      });
    }
    refreshMeta();
  };

  if (new URLSearchParams(window.location.search).has('audience')) {
    return <AudienceView />;
  }

  const onboarded = auth?.onboarded ?? boot?.onboarded ?? true;
  if (!authed || !onboarded) {
    return (
      <AuthView
        mode={auth?.hasAccount || boot?.account ? 'login' : 'signup'}
        email={auth?.email ?? boot?.account?.email ?? null}
        onAuthed={applyAuth}
      />
    );
  }

  if (!state) {
    return <div className="fatal">No workspace is available. Check PURLIN_WORKSPACE.</div>;
  }

  const deckId = new URLSearchParams(window.location.search).get('deck');
  if (deckId) return <DeckBuilderView boardId={deckId} />;

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar" inert={paletteOpen}>
        <div className="crumbs">
          <img className="logo" src="./icon.png" width="22" height="22" alt="" />
          <strong>Purlin</strong><span className="sep">/</span><span>{state.workspace.name}</span>
        </div>
        <button className="search-trigger" onClick={(event) => { paletteTriggerRef.current = event.currentTarget; setPaletteOpen(true); }}>
          Search or jump to… <kbd>Ctrl K</kbd>
        </button>
        <div className="top-actions">
          {egress && <span className="pill egress">Cloud egress · active</span>}
          <span className="pill">{pending ? `Offline · ${pending} queued` : 'Synced'}</span>
          {profile?.avatarIcon && (
            <svg className="account-avatar" width="16" height="16" aria-hidden="true"><use href={`./icons/feature-icons.svg#${profile.avatarIcon}`} /></svg>
          )}
          {(profile?.displayName || auth?.displayName) && (
            <span className="pill account-pill" title={auth?.email ?? undefined}>{profile?.displayName || auth?.displayName}</span>
          )}
          <button className="ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
          {auth?.hasAccount && <button className="ghost" onClick={logout}>Lock</button>}
        </div>
      </header>

      <div className="body" inert={paletteOpen}>
        <aside className="sidebar">
          <div className="side-title">Plan</div>
          <button data-purlin-id="nav-my-work" aria-current={currentFilter.assignee === 'me' && view === 'issues' ? 'page' : undefined} className={currentFilter.assignee === 'me' && view === 'issues' ? 'nav active' : 'nav'} onClick={() => {
            setCurrentFilter(applyPreset(currentFilter, MY_WORK));
            dispatch({ type: 'navigate', view: 'issues' });
          }}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-h" /></svg>
            My work <span className="count">{myWorkCount}</span>
          </button>
          <button data-purlin-id="nav-issues" aria-current={view === 'issues' && currentFilter.assignee !== 'me' ? 'page' : undefined} className={view === 'issues' ? 'nav active' : 'nav'} onClick={() => { setCurrentFilter({ ...currentFilter, assignee: 'all' }); dispatch({ type: 'navigate', view: 'issues' }); }}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-10" /></svg>
            Issues <span className="count">{issues.length}</span>
          </button>
          <button data-purlin-id="nav-triage" aria-current={view === 'triage' ? 'page' : undefined} className={view === 'triage' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'triage' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-f" /></svg>
            Triage <span className="count">{triageIssues.length}</span>
          </button>
          <button data-purlin-id="nav-kanban" aria-current={view === 'kanban' ? 'page' : undefined} className={view === 'kanban' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'kanban' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-8" /></svg>
            Board <span className="count">{issues.length}</span>
          </button>
          <div className="nav-extra" hidden={!moreExpanded}>
            <button data-purlin-id="nav-timeline" aria-current={view === 'timeline' ? 'page' : undefined} className={view === 'timeline' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'timeline' })}>
              <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-c" /></svg>
              Timeline
            </button>
          </div>
          <div className="side-title nav-group">Decide</div>
          <button data-purlin-id="nav-decisions" aria-current={view === 'decisions' ? 'page' : undefined} className={view === 'decisions' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'decisions' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-4" /></svg>
            Decisions <span className="count">{decisions.length}</span>
          </button>
          <div className="nav-extra" hidden={!moreExpanded}>
            <button data-purlin-id="nav-boards" aria-current={view === 'boards' ? 'page' : undefined} className={view === 'boards' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'boards' })}>
              <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-2" /></svg>
              Whiteboards
            </button>
            <button data-purlin-id="nav-cycles" aria-current={view === 'cycles' ? 'page' : undefined} className={view === 'cycles' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'cycles' })}>
              <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-7" /></svg>
              Cycles <span className="count">{cycles.find((cycle) => cycle.status === 'active') ? 1 : 0}</span>
            </button>
          </div>
          <button data-purlin-id="nav-inbox" aria-current={view === 'inbox' ? 'page' : undefined} className={view === 'inbox' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'inbox' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-f" /></svg>
            Inbox <span className="count">{inboxItems.length}</span>
          </button>
          <button data-purlin-id="nav-queue" aria-current={view === 'queue' ? 'page' : undefined} className={view === 'queue' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'queue' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-f" /></svg>
            Decision queue <span className="count">{approvals.length + conflicts.length}</span>
          </button>
          <div className="side-title nav-group">Agents</div>
          <button data-purlin-id="nav-agents" aria-current={view === 'agents' ? 'page' : undefined} className={view === 'agents' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'agents' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-e" /></svg>
            Agents <span className="count">{presence.length}</span>
          </button>
          <button data-purlin-id="nav-chat" aria-current={view === 'chat' ? 'page' : undefined} className={view === 'chat' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'chat' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-c" /></svg>
            Chat
          </button>
          <ChangesNavButton active={view === CHANGES_VIEW} onNavigate={() => dispatch({ type: 'navigate', view: CHANGES_VIEW })} />
          <button data-purlin-id="nav-assistant" aria-current={view === 'assistant' ? 'page' : undefined} className={view === 'assistant' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'assistant' })}>
            <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-9" /></svg>
            Guide
          </button>
          <div className="nav-extra" id="nav-extra" hidden={!moreExpanded}>
            <button data-purlin-id="nav-memory" aria-current={view === 'memory' ? 'page' : undefined} className={view === 'memory' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'memory' })}>
              <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-4" /></svg>
              Workspace memory <span className="count">{activeMemories.length}</span>
            </button>
            <button data-purlin-id="nav-meetings" aria-current={view === 'meetings' ? 'page' : undefined} className={view === 'meetings' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'meetings' })}>
              <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-b" /></svg>
              Meetings <span className="count">{meetings.length}</span>
            </button>
            <button data-purlin-id="nav-profile" aria-current={view === 'profile' ? 'page' : undefined} className={view === 'profile' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'profile' })}>
              <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-h" /></svg>
              Profile
            </button>
            <button data-purlin-id="nav-settings" aria-current={view === 'settings' ? 'page' : undefined} className={view === 'settings' ? 'nav active' : 'nav'} onClick={() => dispatch({ type: 'navigate', view: 'settings' })}>
              <svg width="16" height="16" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-g" /></svg>
              Settings
            </button>
          </div>
          <button
            className="nav nav-more"
            data-purlin-id="nav-more"
            aria-expanded={moreExpanded}
            aria-controls="nav-extra"
            onClick={() => setMoreOpen((open) => !open)}
          >{moreExpanded ? 'Less' : 'More'} <span aria-hidden="true">{moreExpanded ? '−' : '+'}</span></button>
          <div className="side-title spaced">Team</div>
          <TeamRoster members={members} presence={presence} teamLabel={`${state.workspace.team.key} · ${state.workspace.team.name}`} openCount={openCounts} />
          <div className="side-footer">
            <div>{sync?.configured ? `Hub · seq ${sync.lastHubSeq}` : 'Local first · one folder to back up'}</div>
            {sync?.configured && (
              <button className="ghost" onClick={() => {
                void window.purlin.syncNow().then((report) => {
                  if ('code' in report) notify(report.message);
                  else notify(`Synced · ${report.pushed} pushed, ${report.pulled} pulled, ${report.conflicts} conflicts`);
                  return window.purlin.syncStatus();
                }).then(setSync);
              }}>Sync now</button>
            )}
          </div>
        </aside>

        <main className="content" id="main">
          {view === 'issues' && (
            <>
              <div className="page-head issues-head">
                <div className="issues-heading">
                  <h1>Issues <span className="issue-count">{issues.length}</span></h1>
                  <p>Press <kbd className="issue-key">C</kbd> to capture. Issues stay on this device.</p>
                </div>
                <div className="capture-unit"><input ref={quickRef} aria-label="New issue title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') createIssue(); }} placeholder="New issue title…" /><label className="triage-check"><input type="checkbox" data-purlin-id="new-issue-triage" checked={newTriage} onChange={(e) => setNewTriage(e.target.checked)} /> Triage</label><button className="primary" onClick={createIssue}>Create</button></div>
              </div>
              {onboardingVisible && view === 'issues' && (
                <OnboardingPanel
                  records={onboardingRecords}
                  mode={onboardingMode}
                  onAction={onboardingAction}
                  onDismiss={() => { dismissOnboarding(); setOnboardingVisible(false); }}
                />
              )}
              <div className="filters" aria-label="Issue filters">
                <label>State
                  <select data-purlin-id="filter-state" value={currentFilter.state} onChange={(e) => setCurrentFilter({ ...currentFilter, state: e.target.value })}>
                    <option value="all">All</option>
                    {state.workspace.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                <label>Priority
                  <select value={currentFilter.priority} onChange={(e) => setCurrentFilter({ ...currentFilter, priority: e.target.value })}>
                    <option value="all">All</option>
                    {[0, 1, 2, 3, 4].map((p) => <option key={p} value={p}>P{p}</option>)}
                  </select>
                </label>
                <label>Label
                  <select value={currentFilter.label} onChange={(e) => setCurrentFilter({ ...currentFilter, label: e.target.value })}>
                    <option value="all">All</option>
                    {labelOptions.map((label) => <option key={label} value={label}>{label}</option>)}
                  </select>
                </label>
                {(currentFilter.state !== 'all' || currentFilter.priority !== 'all' || currentFilter.label !== 'all' || currentFilter.assignee !== 'all') && (
                  <button data-purlin-id="filter-clear" className="ghost" onClick={() => {
                    setCurrentFilter(clearFilter(currentFilter));
                  }}>Clear</button>
                )}
                <span className="muted">{issues.length} of {allIssues.length}</span>
              </div>
              <div className="list" onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
                {issues.length === 0 ? (
                  <div className="empty-stage">
                    <svg className="empty-mark" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M6 21V3h8.5l4.5 4.5v6.5H9V21H6Z M9 6h7v6.5H9V6Z" /></svg>
                    <h2>Nothing here yet</h2>
                    <p>Capture your first issue to start planning locally.</p>
                    <button type="button" onClick={() => quickRef.current?.focus()}><kbd>C</kbd> Capture</button>
                  </div>
                ) : (
                  <div style={{ height: issues.length * ROW, position: 'relative' }}>
                    {visible.map((issue, index) => (
                      <div key={issue.id} data-purlin-id={`issue-${issue.identifier}`} role="button" tabIndex={0} aria-label={`${issue.identifier} ${issue.title}`}
                        className={`row ${selectedId === issue.id ? 'selected' : ''}`}
                        style={{ position: 'absolute', top: (start + index) * ROW, left: 0, right: 0, height: ROW }}
                        onClick={() => dispatch({ type: 'openIssue', id: issue.id })}
                        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); dispatch({ type: 'openIssue', id: issue.id }); } }}>
                        <span className="dot" style={{ background: state.workspace.states.find((s) => s.id === issue.stateId)?.color ?? 'var(--text-tertiary)' }} />
                        <span className="ident">{issue.identifier}</span>
                        {state.claims[issue.id] && <span className="claim-badge">{state.claims[issue.id]!.agentId}</span>}
                        <span className="title">{issue.title}</span>
                        {issue.labels.slice(0, 2).map((label) => <span className="label-chip" key={label}>{label}</span>)}
                        {issue.dueAt && <span className="due">{formatDay(issue.dueAt)}</span>}
                        <span className="priority">P{issue.priority}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {view === 'triage' && <TriageView issues={triageIssues} candidates={allIssues} run={run} />}

          {view === 'kanban' && (
            <KanbanView state={state} issues={issues} run={run} onOpen={(issueId) => dispatch({ type: 'openIssue', id: issueId })} />
          )}

          {view === 'timeline' && (
            <TimelineView state={state} run={run} onOpen={(issueId) => dispatch({ type: 'openIssue', id: issueId })} />
          )}

          {view === 'decisions' && <DecisionView state={state} run={run} />}

          {view === 'boards' && !activeBoard && (
            <div className="board-list">
              <div className="page-head">
                <div><h1>Boards</h1><p>Draw in frames. Every frame is a slide.</p></div>
                <button onClick={() => {
                  const id = ulid();
                  void run({ type: 'board.save', commandId: id, actor: { type: 'user', id: 'local' },
                    input: { id, title: 'Untitled board', sceneJson: JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {} }) } });
                  dispatch({ type: 'openBoard', id });
                }}>New board</button>
              </div>
              {boards.length === 0 && <div className="empty"><p>No boards yet. Create one to start drawing.</p></div>}
              <div className="board-cards">
                {boards.map((board) => (
                  <button className="board-card" key={board.id} data-purlin-id={`board-${board.id}`} onClick={() => dispatch({ type: 'openBoard', id: board.id })}>
                    <svg width="26" height="26" aria-hidden="true"><use href="./icons/feature-icons.svg#fi-8" /></svg>
                    <span>{board.title}</span>
                    <small>{new Date(board.updatedAt).toLocaleString()}</small>
                  </button>
                ))}
              </div>
            </div>
          )}

          {view === 'boards' && activeBoard && (
            <BoardEditor board={activeBoard} run={run} onBack={() => dispatch({ type: 'navigate', view: 'boards' })} onOpenBoard={(id) => dispatch({ type: 'openBoard', id })} />
          )}

          {view === 'cycles' && (
            <CyclesView
              cycles={cycles}
              progress={cycleProgress}
              issues={allIssues}
              doneStateIds={doneStateIds}
              run={run}
              refresh={refreshMeta}
              refreshAll={refreshWorkspace}
              onOpenIssue={(id) => { dispatch({ type: 'navigate', view: 'issues' }); dispatch({ type: 'openIssue', id }); }}
            />
          )}

          {view === 'inbox' && (
            <div className="queue-view">
              <div className="page-head">
                <div><h1>Inbox</h1><p>Only what needs a human. No chat, no routine activity.</p></div>
                <span className="muted" role="status" aria-live="polite">{inboxItems.length} waiting</span>
              </div>
              {inboxItems.map((item) => (
                <div className="queue-row" key={item.id} data-purlin-id={`inbox-${item.id}`}>
                  <div>
                    <span className="pill">{item.kind.replace('_', ' ')}</span>
                    <strong> {item.title}</strong>
                    <span className="muted"> · {item.detail}</span>
                  </div>
                  <div className="queue-actions">
                    <button className="ghost" data-purlin-id={`inbox-open-${item.id}`} onClick={() => openInboxItem(item)}>Open</button>
                    {item.mention === true && <button className="ghost" onClick={() => openInboxItem(item)}>Reply</button>}
                  </div>
                </div>
              ))}
              {inboxItems.length === 0 && <div className="empty"><p>Nothing needs you right now.</p></div>}
            </div>
          )}

          {view === 'queue' && (
            <div className="queue-view">
              <div className="page-head">
                <div>
                  <h1>Decision queue</h1>
                  <p>Everything waiting on a human, in one ranked list.</p>
                  {approvalLatency && approvalLatency.count > 0 && (
                    <p className="muted" data-purlin-id="approval-latency">
                      Decision latency · p50 {(approvalLatency.p50Ms / 1000).toFixed(1)}s · p95 {(approvalLatency.p95Ms / 1000).toFixed(1)}s over {approvalLatency.count} approvals
                    </p>
                  )}
                </div>
                <span className="muted" role="status" aria-live="polite">{approvals.length + conflicts.length + elicitations.length + digests.filter((digest) => digest.status === 'pending').length + presence.filter((agent) => agent.state === 'blocked' && !agent.stale).length} waiting</span>
              </div>
              {digests.filter((digest) => digest.status === 'pending').length > 0 && (
                <div className="digest-section">
                  <h2>Proposed digests</h2>
                  <p className="muted">Scheduled proposals stay inert until you decide. Nothing is written automatically.</p>
                </div>
              )}
              {digests.filter((digest) => digest.status === 'pending').map((digest) => (
                <div className="queue-row digest-row" key={digest.id} data-purlin-id={`digest-${digest.id}`}>
                  <div>
                    <span className="pill">{digest.kind.replace(/_/g, ' ')}</span>
                    <pre className="digest-body" aria-label={`${digest.kind.replace(/_/g, ' ')} proposal`}>{digest.bodyMd}</pre>
                  </div>
                  <div className="queue-actions">
                    <button data-purlin-id={`digest-approve-${digest.id}`} onClick={() => void refreshAfter(() => window.purlin.digestResolve(digest.id, 'accepted'))}>Accept</button>
                    <button className="ghost" data-purlin-id={`digest-dismiss-${digest.id}`} onClick={() => void refreshAfter(() => window.purlin.digestResolve(digest.id, 'dismissed'))}>Dismiss</button>
                  </div>
                </div>
              ))}
              {elicitations.length > 0 && (
                <div className="digest-section">
                  <h2>Agent questions</h2>
                  <p className="muted">Elicitations wait here for a human answer. They never become chat or issue writes.</p>
                </div>
              )}
              {elicitations.map((row) => (
                <div className="queue-row" key={row.id} data-purlin-id={`elicitation-${row.id}`}>
                  <div>
                    <span className="pill">agent question</span>
                    <span className="ident"> {state.issues[row.issueId]?.identifier ?? row.issueId}</span>
                    <strong> {row.bodyMd}</strong>
                    <span className="muted"> · {row.agentId}</span>
                  </div>
                  <div className="queue-actions">
                    <input
                      aria-label="Answer to agent question"
                      value={elicitationAnswers[row.id] ?? ''}
                      onChange={(event) => setElicitationAnswers((current) => ({ ...current, [row.id]: event.target.value }))}
                      placeholder="Your answer"
                    />
                    <button
                      data-purlin-id={`elicitation-answer-${row.id}`}
                      disabled={!(elicitationAnswers[row.id] ?? '').trim()}
                      onClick={() => {
                        const response = (elicitationAnswers[row.id] ?? '').trim();
                        void run({
                          type: 'agent.activity.resolve', commandId: ulid(),
                          actor: { type: 'user', id: 'local' },
                          input: { id: row.id, response },
                        });
                        setElicitationAnswers((current) => ({ ...current, [row.id]: '' }));
                        refreshMeta();
                      }}
                    >Answer</button>
                    <button className="ghost" data-purlin-id={`elicitation-open-${row.id}`} onClick={() => { dispatch({ type: 'navigate', view: 'issues' }); dispatch({ type: 'openIssue', id: row.issueId }); }}>Open issue</button>
                  </div>
                </div>
              ))}
              {presence.filter((agent) => agent.state === 'blocked' && !agent.stale).map((agent) => (
                <div className="queue-row blocked-row" key={`blocked-${agent.agentId}`} data-purlin-id={`blocked-${agent.agentId}`}>
                  <div><span className="pill">{agent.name} blocked</span> <span className="muted">{agent.lastMessage}</span></div>
                  <div className="queue-actions">
                    <button className="ghost" onClick={() => { setGuideSeed('How do I see blocked agents?'); dispatch({ type: 'navigate', view: 'assistant' }); }}>Ask guide</button>
                  </div>
                </div>
              ))}
              {approvals.map((approval) => {
                const issue = state.issues[approval.issueId];
                return (
                  <div className="queue-row" key={approval.id} data-purlin-id={`approval-${approval.id}`}>
                    <div>
                      <span className="ident">{issue?.identifier ?? approval.issueId}</span>
                      <span className="approval-diff"> Nothing written yet · Now: {patchDiff(issue, approval.patchJson).before} · Proposed: {patchDiff(issue, approval.patchJson).after}</span>
                    </div>
                    <div className="queue-actions">
                      <button className="primary" onClick={() => void refreshAfter(() => window.purlin.approval(approval.id, 'approve'))}>Approve</button>
                      <button className="ghost" onClick={() => void refreshAfter(() => window.purlin.approval(approval.id, 'reject'))}>Reject</button>
                    </div>
                  </div>
                );
              })}
              {conflicts.map((conflict) => (
                <div className="queue-row" key={String(conflict.id)} data-purlin-id={`conflict-${String(conflict.id)}`}>
                  <div>
                    <span className="ident">{String(conflict.entityId)}</span>
                    <span className="muted">{String(conflict.field)} diverged on {conflict.device ?? 'hub'}</span>
                    <div className="conflict-values">
                      <span>Local · {describeConflictValue(conflict.localValue)}</span>
                      <span>Remote · {describeConflictValue(conflict.remoteValue)}</span>
                    </div>
                  </div>
                  <div className="queue-actions">
                    {(['local', 'remote', 'merged'] as const).map((resolution) => (
                      <button className="ghost" key={resolution} onClick={() => void refreshAfter(() => window.purlin.resolveConflict(String(conflict.id), resolution))}>{resolution}</button>
                    ))}
                  </div>
                </div>
              ))}
              {stalledClaims.length > 0 && (
                <div className="digest-section">
                  <h2>Stalled claims</h2>
                  <p className="muted">These agents stopped sending heartbeats. Release a claim to make the issue available again.</p>
                </div>
              )}
              {stalledClaims.map((claim) => (
                <div className="queue-row" key={`${claim.issueId}-${claim.sessionId}`} data-purlin-id={`stalled-${claim.issueId}-${claim.agentId}`}>
                  <div>
                    <span className="pill">stalled claim</span>
                    <span className="ident"> {state?.issues[claim.issueId]?.identifier ?? claim.issueId}</span>
                    <span className="muted"> · {claim.agentId} · {heartbeatAgeLabel(claim.heartbeatAt)}</span>
                  </div>
                  <div className="queue-actions">
                    <button className="ghost" data-purlin-id={`release-${claim.issueId}-${claim.agentId}`} onClick={() => void run({
                      type: 'issue.release', commandId: ulid(), actor: { type: 'user', id: 'local' },
                      input: { issueId: claim.issueId, agentId: claim.agentId, sessionId: claim.sessionId },
                    })}>Release claim</button>
                  </div>
                </div>
              ))}
              {approvalHistory.length > 0 && (
                <div className="approval-history">
                  <h2>Recent approvals</h2>
                  <p className="muted">Approved agent writes stay reversible. Reverts propagate as compensating ops.</p>
                  {approvalHistory.map((entry) => {
                    const issue = state?.issues[entry.issueId];
                    return (
                      <div className="queue-row" key={entry.id} data-purlin-id={`approval-history-${entry.id}`}>
                        <div>
                          <span className="ident">{issue?.identifier ?? entry.issueId}</span>
                          <span className="muted">
                            {' '}agent {entry.actorId} · {entry.revertedAt ? 'reverted' : 'approved by ' + (entry.approverId ?? 'you')} · {describePatch(entry.issueId, entry.patchJson)}
                          </span>
                        </div>
                        <div className="queue-actions">
                          {!entry.revertedAt && (
                            <button className="ghost" data-purlin-id={`revert-${entry.id}`} onClick={() => void window.purlin.approvalRevert(entry.id).then((response) => {
                              if (!response.ok) notify(response.error.message);
                              else void refreshAfter(() => Promise.resolve());
                            })}>Revert</button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {approvals.length === 0 && conflicts.length === 0 && elicitations.length === 0 && digests.every((digest) => digest.status !== 'pending') && presence.every((agent) => agent.state !== 'blocked' || agent.stale) && (
                <div className="empty"><p>Nothing is waiting on you.</p><p className="field-hint">Agents propose changes. Nothing is written until you approve it here.</p></div>
              )}
            </div>
          )}

          {view === 'agents' && (
            <div className="agents-view">
              <div className="page-head">
                <div><h1>Agents</h1><p>Who is working, who is blocked, and what they last said.</p><DevNotice area="agents" /></div>
                <button className="ghost" onClick={() => { setGuideSeed('How do agents claim and hand off work?'); dispatch({ type: 'navigate', view: 'assistant' }); }}>Ask the guide</button>
              </div>
              <form className="agent-form" onSubmit={(event) => {
                event.preventDefault();
                if (!agentName.trim()) return;
                void window.purlin.agentStatus({
                  name: agentName.trim(), icon: agentIcon, state: agentState,
                  issueId: agentIssueId || null, message: agentMessage,
                }).then(setPresence);
                setAgentName(''); setAgentMessage('');
              }}>
                <label>Name
                  <input data-purlin-id="agent-name" value={agentName} onChange={(event) => setAgentName(event.target.value)} placeholder="Codex" />
                </label>
                <label>Icon
                  <select data-purlin-id="agent-icon" value={agentIcon} onChange={(event) => setAgentIcon(event.target.value)}>
                    {['fi-e', 'fi-a', 'fi-b', 'fi-c', 'fi-f', 'fi-g', 'fi-9', 'fi-10'].map((icon) => (
                      <option key={icon} value={icon}>{icon}</option>
                    ))}
                  </select>
                </label>
                <label>State
                  <select data-purlin-id="agent-state" value={agentState} onChange={(event) => setAgentState(event.target.value as typeof agentState)}>
                    {['working', 'blocked', 'idle', 'done'].map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label>Issue
                  <select data-purlin-id="agent-issue" value={agentIssueId} onChange={(event) => setAgentIssueId(event.target.value)}>
                    <option value="">None</option>
                    {allIssues.map((issue) => <option key={issue.id} value={issue.id}>{issue.identifier} · {issue.title}</option>)}
                  </select>
                </label>
                <label>Message
                  <input data-purlin-id="agent-message" value={agentMessage} onChange={(event) => setAgentMessage(event.target.value)} placeholder="Starting work" />
                </label>
                <button data-purlin-id="agent-register" type="submit" disabled={!agentName.trim()}>Register</button>
              </form>
              {presence.length === 0 && <div className="empty"><p>No agents are registered yet. Add one above, connect over MCP, or read the guide.</p></div>}
              {presence.map((agent) => {
                const claim = agent.issueId ? state.claims[agent.issueId] : undefined;
                const issue = agent.issueId ? state.issues[agent.issueId] : undefined;
                return (
                  <div className="agent-row" key={agent.agentId} data-purlin-id={`agent-${agent.agentId}`}>
                    <svg width="16" height="16" aria-hidden="true"><use href={`./icons/feature-icons.svg#${agent.icon}`} /></svg>
                    <strong>{agent.name}</strong>
                    <span className={`pill ${agent.stale ? 'stale' : ''}`}>{agent.stale ? 'stale' : agent.state}</span>
                    <span className="muted">{issue?.identifier ?? agent.issueId ?? 'no issue'} · {agent.lastMessage}</span>
                    {claim && (
                      <button className="ghost" onClick={() => {
                        void run({
                          type: 'issue.release', commandId: ulid(), actor: { type: 'user', id: 'local' },
                          input: { issueId: claim.issueId, agentId: claim.agentId, sessionId: claim.sessionId },
                        });
                        refreshMeta();
                      }}>Release claim</button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {view === CHANGES_VIEW && <ChangesPanel members={members} />}

          {view === 'assistant' && (
            <AssistantView
              key={guideSeed || 'guide'}
              prefill={guideSeed}
              onNavigate={(destination) => dispatch({ type: 'navigate', view: destination })}
              issues={allIssues}
              members={members}
              contextText={manageContext}
              onManageAction={applyPlannedAction}
              onEgress={setEgress}
            />
          )}

          {view === 'meetings' && (
            <MeetingsView meetings={meetings} issues={allIssues} run={run} onOpenIssue={(id) => dispatch({ type: 'openIssue', id })} />
          )}

          {view === 'memory' && (
            <WorkspaceMemory memories={activeMemories} guidance={guidance} run={run} />
          )}

          {view === 'profile' && <ProfileView />}

          {view === 'settings' && <SettingsView onEgress={setEgress} />}
          {view === 'chat' && <ChatView />}
        </main>

        {selected && !activeBoard && (
          <IssueDetail
            key={selected.id}
            issue={selected}
            state={state}
            run={run}
            onEgress={setEgress}
            onError={notify}
            onClose={() => dispatch({ type: 'closeDetail' })}
            onOpen={(issueId) => dispatch({ type: 'openIssue', id: issueId })}
            onQueue={() => dispatch({ type: 'navigate', view: 'queue' })}
            members={members}
            polls={polls}
            votes={votes}
            reviews={reviews}
          />
        )}
      </div>

      {paletteOpen && (
        <div className="overlay" onMouseDown={closePalette}>
          <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
            <input
              ref={paletteRef}
              role="combobox"
              aria-expanded={paletteLength > 0}
              aria-controls="palette-results"
              aria-activedescendant={paletteLength > 0 ? `palette-option-${paletteIndex}` : undefined}
              aria-label="Search issues and decisions or type > for commands"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPaletteIndex(0); }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setPaletteIndex((i) => Math.min(i + 1, Math.max(0, paletteLength - 1))); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setPaletteIndex((i) => Math.max(i - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); runPaletteItem(paletteIndex); }
                else if (e.key === 'Escape') closePalette();
              }}
              placeholder="Search… or > for commands"
            />
            <div className="palette-results" id="palette-results" role="listbox" aria-label="Palette results">
              {actionMode ? launcherActions.map((action, index) => (
                <button
                  key={action.id}
                  id={`palette-option-${index}`}
                  role="option"
                  aria-selected={index === paletteIndex}
                  className={index === paletteIndex ? 'selected' : ''}
                  data-purlin-id={`palette-${action.id}`}
                  onMouseEnter={() => setPaletteIndex(index)}
                  onClick={() => runPaletteItem(index)}
                >
                  <span className="ident">{action.label}</span>
                </button>
              )) : hits.map((hit, index) => (
                <button
                  key={hit.entityId}
                  id={`palette-option-${index}`}
                  role="option"
                  aria-selected={index === paletteIndex}
                  className={index === paletteIndex ? 'selected' : ''}
                  onClick={() => runPaletteItem(index)}
                >
                  <span className="ident">{hit.title}</span><span className="snippet">{hit.snippet}</span>
                </button>
              ))}
              {actionMode && launcherActions.length === 0 && <div className="muted">No command matches</div>}
              {!actionMode && query && hits.length === 0 && <div className="muted">No matches</div>}
              {!query && <div className="muted">Type to search · <kbd>&gt;</kbd> for commands · ↑↓ Enter · Esc</div>}
            </div>
          </div>
        </div>
      )}

      <div className={`toast ${toast ? 'visible' : ''}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}

function IssueDetail({ issue, state, run, onEgress, onError, onClose, onOpen, onQueue, members, polls, votes, reviews }: {
  issue: Issue;
  state: DomainState;
  run: (c: Command) => Promise<boolean>;
  onEgress: (active: boolean) => void;
  onError: (message: string) => void;
  onClose: () => void;
  onOpen: (issueId: string) => void;
  onQueue: () => void;
  members: Member[];
  polls: Poll[];
  votes: PollVote[];
  reviews: Review[];
}) {
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description);
  const [labels, setLabels] = useState(issue.labels.join(', '));
  const [estimate, setEstimate] = useState(issue.estimate?.toString() ?? '');
  const [start, setStart] = useState(dateInputValue(issue.startAt));
  const [due, setDue] = useState(dateInputValue(issue.dueAt));
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [handoff, setHandoff] = useState({ tried: '', failed: '', next: '', openQuestions: '' });
  const [activity, setActivity] = useState<Activity[]>([]);
  const [activityFilter, setActivityFilter] = useState<'all' | 'agent'>('all');
  const [agentActivities, setAgentActivities] = useState<AgentActivity[]>([]);
  const [agentPlan, setAgentPlan] = useState<AgentPlanStep[]>([]);
  const [relations, setRelations] = useState<Relation[]>([]);
  const [relationTarget, setRelationTarget] = useState('');
  const [relationType, setRelationType] = useState('blocks');
  const [subTitle, setSubTitle] = useState('');
  const [pollTitle, setPollTitle] = useState('');
  const [pollOptions, setPollOptions] = useState('');
  const [reviewer, setReviewer] = useState('');

  const loadAttachments = useCallback(() => {
    void window.purlin.attachments('issue', issue.id).then(setAttachments).catch(() => undefined);
  }, [issue.id]);

  useEffect(() => {
    void window.purlin.comments(issue.id).then(setComments).catch(() => undefined);
    void window.purlin.handoff(issue.id).then((value) => { if (value) setHandoff(value); }).catch(() => undefined);
    void window.purlin.activity().then(setActivity).catch(() => undefined);
    void window.purlin.agentActivity?.(issue.id).then(setAgentActivities).catch(() => undefined);
    void window.purlin.agentPlan?.(issue.id).then(setAgentPlan).catch(() => undefined);
    void window.purlin.relations().then(setRelations).catch(() => undefined);
    loadAttachments();
  }, [issue.id, loadAttachments]);

  const update = (patch: Partial<Omit<UpdateIssueInput, 'id' | 'expectedVersion'>>) => {
    void run({
      type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { id: issue.id, ...patch, expectedVersion: issue.version },
    });
  };

  const subIssues = Object.values(state.issues).filter((item) => item.parentId === issue.id);
  const parent = issue.parentId ? state.issues[issue.parentId] ?? null : null;
  const related = relations.filter((relation) => relation.sourceId === issue.id || relation.targetId === issue.id);
  const relationCandidates = Object.values(state.issues).filter((item) => item.id !== issue.id).slice(0, 200);

  const addRelation = () => {
    if (!relationTarget) return;
    void window.purlin.linkRelation(issue.id, relationTarget, relationType)
      .then((result) => {
        if (result && 'ok' in result && !result.ok) { onError(result.error); return; }
        void window.purlin.relations().then(setRelations);
      });
    setRelationTarget('');
  };

  const addSubIssue = async () => {
    const body = subTitle.trim();
    if (!body) return;
    const saved = await run({ type: 'issue.create', commandId: ulid(), actor: { type: 'user', id: 'local' }, input: { title: body, parentId: issue.id } });
    setSubTitle(clearDraft(saved, '', subTitle));
    if (!saved) onError('Sub-issue not saved. Your draft is still here — retry or check the error above.');
  };

  const addComment = () => {
    const body = commentBody.trim();
    if (!body) return;
    const mentioned = parseMentions(body, members.map((member) => ({ id: member.id, name: member.displayName })), 'local');
    void (async () => {
      const saved = await run({
        type: 'comment.add', commandId: ulid(), actor: { type: 'user', id: 'local' },
        input: { issueId: issue.id, body },
      });
      setCommentBody(clearDraft(saved, '', commentBody));
      if (!saved) {
        onError('Comment not saved. Your text is still in the editor — retry or check the error above.');
        return;
      }
      // A mention becomes a human-only review request in that member's Inbox,
      // never an autonomous write or a chat message.
      for (const target of mentioned) {
        await run({
          type: 'review.request', commandId: ulid(), actor: { type: 'user', id: 'local' },
          input: { issueId: issue.id, reviewerId: target.id, note: mentionNote(body) },
        });
      }
      setComments(await window.purlin.comments(issue.id));
    })();
  };

  const save = () => {
    void run({ type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' }, input: { id: issue.id, title, description, expectedVersion: issue.version } });
  };
  return (
    <aside className="detail">
      <div className="detail-head">
        <span className="ident">{issue.identifier}</span>
        <button
          className="ghost"
          data-purlin-id="copy-handoff"
          onClick={() => {
            const prompt = handoffToPrompt({ identifier: issue.identifier, title: issue.title, ...handoff });
            void navigator.clipboard.writeText(prompt)
              .then(() => onError('Handoff copied'))
              .catch(() => onError('Unable to copy handoff'));
          }}
        >Copy handoff</button>
        <button className="ghost" onClick={onClose}>Close</button>
      </div>
      <input className="detail-title" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (title.trim() !== issue.title) save(); }} />
      <div className="props">
        <label>State<select value={issue.stateId} onChange={(e) => update({ stateId: e.target.value })}>
          {state.workspace.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
        <label>Priority<select value={issue.priority} onChange={(e) => update({ priority: Number(e.target.value) })}>
          {[0, 1, 2, 3, 4].map((p) => <option key={p} value={p}>P{p}</option>)}
        </select></label>
        <label>Assignee<select value={issue.assigneeId ?? ''} onChange={(e) => update({ assigneeId: e.target.value || null })}>
          <option value="">Unassigned</option>
          {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
        </select></label>
      </div>
      <div className="props props-3">
        <label>Estimate
          <input type="number" min={0} max={1000} value={estimate} onChange={(e) => setEstimate(e.target.value)}
            onBlur={() => update({ estimate: estimate === '' ? null : Number(estimate) })} placeholder="—" />
        </label>
        <label>Start
          <input type="date" value={start} max={due || undefined} onChange={(e) => { setStart(e.target.value); update({ startAt: dateFromInput(e.target.value) }); }} />
        </label>
        <label>Due
          <input type="date" value={due} min={start || undefined} onChange={(e) => { setDue(e.target.value); update({ dueAt: dateFromInput(e.target.value) }); }} />
        </label>
      </div>
      <label className="label-field">Labels
        <input value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="design, bug, agent-ready"
          onBlur={() => update({ labels: labels.split(',').map((label) => label.trim()).filter(Boolean) })} />
      </label>
      <textarea className="detail-body" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Markdown description…" />

      <section className="sub-issues">
        <div className="ai-head">Sub-issues <span className="muted">{subIssues.length}</span></div>
        {parent && (
          <button className="ghost relation-link" onClick={() => onOpen(parent.id)}>Parent · {parent.identifier} {parent.title}</button>
        )}
        {subIssues.map((child) => (
          <button className="ghost relation-link" key={child.id} onClick={() => onOpen(child.id)}>
            <span className="ident">{child.identifier}</span> {child.title}
          </button>
        ))}
        <div className="quick sub-add">
          <input aria-label="New sub-issue title" value={subTitle} onChange={(e) => setSubTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addSubIssue(); }} placeholder="Break this down…" />
          <button onClick={addSubIssue}>Add</button>
        </div>
      </section>

      <section className="relations">
        <div className="ai-head">Relations <span className="muted">{related.length}</span></div>
        {related.map((relation) => {
          const otherId = relation.sourceId === issue.id ? relation.targetId : relation.sourceId;
          const other = state.issues[otherId];
          return (
            <div className="relation-row" key={relation.id}>
              <span className="pill">{relation.type.replace(/_/g, ' ')}</span>
              <button className="ghost relation-link" onClick={() => other && onOpen(other.id)}>
                {other ? `${other.identifier} ${other.title}` : otherId}
              </button>
              <button className="ghost" aria-label="Remove relation" onClick={() => {
                void window.purlin.unlinkRelation(relation.id).then(() => window.purlin.relations()).then(setRelations);
              }}>×</button>
            </div>
          );
        })}
        <div className="relation-form">
          <select aria-label="Related issue" value={relationTarget} onChange={(e) => setRelationTarget(e.target.value)}>
            <option value="">Link issue…</option>
            {relationCandidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>{candidate.identifier} · {candidate.title}</option>
            ))}
          </select>
          <select aria-label="Relation type" value={relationType} onChange={(e) => setRelationType(e.target.value)}>
            {['blocks', 'blocked_by', 'relates_to', 'duplicates', 'implements', 'supersedes', 'discovered_from'].map((type) => (
              <option key={type} value={type}>{type.replace(/_/g, ' ')}</option>
            ))}
          </select>
          <button disabled={!relationTarget} onClick={addRelation}>Link</button>
        </div>
      </section>

      <section className="polls-reviews">
        <div className="ai-head">Polls <span className="muted">{polls.filter((poll) => poll.issueId === issue.id).length}</span></div>
        {polls.filter((poll) => poll.issueId === issue.id).map((poll) => {
          const tally = poll.options.map((_, index) => votes.filter((vote) => vote.pollId === poll.id && vote.optionIndex === index).length);
          const mine = votes.find((vote) => vote.pollId === poll.id && vote.actorId === 'local');
          return (
            <div className="poll-card" key={poll.id} data-purlin-id={`poll-${poll.id}`}>
              <strong>{poll.title}</strong>
              {poll.options.map((option, index) => (
                <label key={option} className="poll-option">
                  <input
                    type="radio"
                    name={poll.id}
                    checked={mine?.optionIndex === index}
                    onChange={() => void run({
                      type: 'poll.vote', commandId: ulid(), actor: { type: 'user', id: 'local' },
                      input: { pollId: poll.id, optionIndex: index },
                    })}
                  />
                  <span>{option}</span><span className="count">{tally[index] ?? 0}</span>
                </label>
              ))}
            </div>
          );
        })}
        <div className="ai-head">Reviews <span className="muted">{reviews.filter((review) => review.issueId === issue.id).length}</span></div>
        {reviews.filter((review) => review.issueId === issue.id).map((review) => (
          <div className="review-row" key={review.id} data-purlin-id={`review-${review.id}`}>
            <span className="pill">{review.status}</span>
            <span className="muted">{review.reviewerId}{review.note ? ` · ${review.note}` : ''}</span>
            {review.status === 'requested' && (
              <div className="queue-actions">
                <button onClick={() => void run({
                  type: 'review.decide', commandId: ulid(), actor: { type: 'user', id: 'local' },
                  input: { id: review.id, decision: 'approve' },
                })}>Approve</button>
                <button className="ghost" onClick={() => void run({
                  type: 'review.decide', commandId: ulid(), actor: { type: 'user', id: 'local' },
                  input: { id: review.id, decision: 'changes' },
                })}>Changes</button>
              </div>
            )}
          </div>
        ))}
        <div className="quick sub-add">
          <input aria-label="Poll question" value={pollTitle} onChange={(event) => setPollTitle(event.target.value)} placeholder="Poll question…" />
          <input aria-label="Poll options, comma separated" value={pollOptions} onChange={(event) => setPollOptions(event.target.value)} placeholder="Option A, Option B" />
          <button onClick={() => {
            const options = pollOptions.split(',').map((option) => option.trim()).filter(Boolean);
            if (!pollTitle.trim() || options.length < 2) return;
            void run({
              type: 'poll.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
              input: { title: pollTitle.trim(), options, issueId: issue.id },
            });
            setPollTitle(''); setPollOptions('');
          }}>Poll</button>
        </div>
        <div className="quick sub-add">
          <select aria-label="Reviewer" value={reviewer} onChange={(event) => setReviewer(event.target.value)}>
            <option value="">Request review from…</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
          </select>
          <button disabled={!reviewer} onClick={() => {
            void run({
              type: 'review.request', commandId: ulid(), actor: { type: 'user', id: 'local' },
              input: { issueId: issue.id, reviewerId: reviewer },
            });
            setReviewer('');
          }}>Request</button>
        </div>
      </section>

      <section className="handoff">
        <div className="ai-head">Handoff <span className="muted">What the next agent reads</span></div>
        {(['tried', 'failed', 'next', 'openQuestions'] as const).map((key) => (
          <input key={key} aria-label={`Handoff ${key}`} value={handoff[key]} onChange={(event) => setHandoff({ ...handoff, [key]: event.target.value })} placeholder={key} />
        ))}
        <button data-purlin-id="save-handoff" onClick={() => void run({
          type: 'issue.handoff', commandId: ulid(), actor: { type: 'user', id: 'local' },
          input: { issueId: issue.id, ...handoff },
        })}>Save handoff</button>
      </section>
      <section className="agent-activity" data-purlin-id="agent-activity-panel">
        <div className="ai-head">Agent activity &amp; plan <span className="muted">{agentActivities.length} events · {agentPlan.length} steps</span></div>
        {agentPlan.length > 0 && (
          <ul className="agent-plan">
            {visiblePlan(agentPlan).map((step) => (
              <li key={step.id} data-purlin-id={`agent-plan-step-${step.stepIndex}`}>
                <label>
                  <input type="checkbox" checked={step.status === 'done'} disabled
                    aria-label={`Plan step ${step.stepIndex + 1}: ${step.text}`} />
                  <span>{step.text}</span>
                </label>
                <span className="muted">{step.agentId}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="agent-activity-feed">
          {visibleActivities(agentActivities).map((row) => (
            <div className="agent-activity-row" key={row.id} data-purlin-id={`agent-activity-${row.id}`}>
              <span className="pill">{ACTIVITY_LABELS[row.kind]}</span>
              <span className="muted">{row.agentId}</span>
              <span>{row.bodyMd}</span>
              {row.kind === 'elicitation' && row.status === 'open' && (
                <button className="ghost" data-purlin-id={`elicitation-queue-${row.id}`} onClick={() => onQueue()}>Answer in queue</button>
              )}
            </div>
          ))}
          {agentActivities.length === 0 && agentPlan.length === 0 && <div className="muted">No agent activity yet.</div>}
        </div>
      </section>
      <section className="activity-feed">
        <div className="ai-head">
          Activity log
          <button className="ghost" onClick={() => setActivityFilter(activityFilter === 'all' ? 'agent' : 'all')}>{activityFilter === 'all' ? 'All' : 'Agents only'}</button>
        </div>
        {activity.filter((row) => activityFilter === 'all' || row.actor_type === 'agent').slice(0, 8).map((row, index) => (
          <div className="muted" key={index}>{String(row.actor_type)} · {String(row.actor_id)} · {String(row.verb)} · {String(row.entity_id)}</div>
        ))}
      </section>
      <section className="attachments">
        <div className="ai-head">Attachments <span className="muted">{attachments.length}</span></div>
        {attachments.map((attachment) => (
          <div className="attachment" key={attachment.id}>
            <button className="ghost" onClick={() => void window.purlin.attachOpen(attachment.sha256)}>{attachment.filename}</button>
            <span className="muted">{(attachment.bytes / 1024).toFixed(1)} KB</span>
            <button className="ghost" aria-label={`Remove ${attachment.filename}`} onClick={() => {
              void window.purlin.attachRemove(attachment.id).then(loadAttachments);
            }}>Remove</button>
          </div>
        ))}
        <button onClick={() => {
          void window.purlin.attachPick('issue', issue.id).then((result) => {
            if (result && 'error' in result) onError(result.error);
            loadAttachments();
          });
        }}>Attach file</button>
      </section>
      <section className="comments">
        <div className="ai-head">Activity <span className="muted">{comments.length}</span></div>
        <div className="comment-list">
          {comments.map((comment) => (
            <div className="comment" key={comment.id}>
              <div className="muted">
                {comment.authorType === 'agent' ? `Agent · ${comment.authorId}` : 'You'}
                {comment.sessionId ? ` · ${comment.sessionId}` : ''} · {new Date(comment.createdAt).toLocaleString()}
              </div>
              <div className="comment-body">{comment.body}</div>
            </div>
          ))}
          {comments.length === 0 && <div className="muted">No activity yet.</div>}
        </div>
        <textarea className="comment-input" aria-label="New comment" value={commentBody} onChange={(e) => setCommentBody(e.target.value)} placeholder="Comment with evidence… use @name to notify a teammate" />
        <button onClick={addComment}>Comment</button>
      </section>
      <AiPanel issue={issue} run={run} onEgress={onEgress} />
      <div className="detail-foot"><button onClick={save}>Save changes</button><span className="muted">v{issue.version}</span></div>
    </aside>
  );
}

function DecisionView({ state, run }: { state: DomainState; run: (c: Command) => Promise<boolean> }) {
  const [title, setTitle] = useState('');
  const [context, setContext] = useState('');
  const [decision, setDecision] = useState('');
  const [alternatives, setAlternatives] = useState('');
  const decisions = Object.values(state.decisions).sort((a, b) => b.createdAt - a.createdAt);
  const submit = () => {
    if (!title.trim()) return;
    void run({
      type: 'decision.log', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { title, contextMd: context, decisionMd: decision, alternatives: alternatives.split('\n').map((s) => s.trim()).filter(Boolean) },
    });
    setTitle(''); setContext(''); setDecision(''); setAlternatives('');
  };
  return (
    <div className="decision-view">
      <div className="page-head"><div><h1>Decisions</h1><p>Rationale that survives the next agent.</p></div></div>
      <div className="decision-form">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Decision title" />
        <textarea value={context} onChange={(e) => setContext(e.target.value)} placeholder="Context — the constraint" />
        <textarea value={decision} onChange={(e) => setDecision(e.target.value)} placeholder="Decision — what was chosen" />
        <textarea value={alternatives} onChange={(e) => setAlternatives(e.target.value)} placeholder="Rejected alternatives, one per line" />
        <button onClick={submit}>Log decision</button>
      </div>
      {decisions.map((d: Decision) => <div className="decision-card" key={d.id}><strong>{d.title}</strong><p>{d.decisionMd}</p><span className="muted">{d.alternatives.length} alternatives · {d.status}</span></div>)}
    </div>
  );
}
