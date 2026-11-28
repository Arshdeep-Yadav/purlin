import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ulid, type Command, type DomainState, type Issue, type StateDef } from '@purlin/core';

export const DAY = 86_400_000;
const ZOOMS = [10, 26, 52] as const;

export function startOfDay(value: number): number {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Calendar-day index, independent of DST (UTC midnight counting). */
export function calendarDayIndex(value: number): number {
  const date = new Date(value);
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);
}

export function calendarDayDiff(from: number, to: number): number {
  return calendarDayIndex(to) - calendarDayIndex(from);
}

export function addCalendarDays(value: number, days: number): number {
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

export function startOfWeek(value: number): number {
  const date = new Date(value);
  return addCalendarDays(value, -((date.getDay() + 6) % 7));
}

export function dateInputValue(value: number | null): string {
  if (!value) return '';
  const date = new Date(value);
  const pad = (size: number) => String(size).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dateFromInput(value: string): number | null {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatDay(value: number): string {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export type Span = { start: number; end: number; missing: 'start' | 'due' | null };

export function spanFor(issue: Issue): Span {
  const today = startOfDay(issue.createdAt);
  if (issue.startAt != null && issue.dueAt != null) {
    return { start: startOfDay(issue.startAt), end: startOfDay(issue.dueAt), missing: null };
  }
  if (issue.startAt != null) {
    return { start: startOfDay(issue.startAt), end: startOfDay(issue.startAt), missing: 'due' };
  }
  if (issue.dueAt != null) {
    const due = startOfDay(issue.dueAt);
    return { start: due, end: due, missing: 'start' };
  }
  return { start: today, end: today, missing: null };
}

export function rangeFor(issues: Issue[], today: number): { start: number; end: number } {
  let start = startOfWeek(addCalendarDays(today, -14));
  let end = addCalendarDays(today, 42);
  for (const issue of issues) {
    if (issue.startAt == null && issue.dueAt == null) continue;
    const span = spanFor(issue);
    start = Math.min(start, startOfWeek(addCalendarDays(span.start, -7)));
    end = Math.max(end, addCalendarDays(span.end, 10));
  }
  return { start, end };
}

export function weeksBetween(start: number, end: number): Array<{ label: string; leftDay: number }> {
  const result: Array<{ label: string; leftDay: number }> = [];
  let cursor = startOfWeek(start);
  while (cursor < end) {
    const date = new Date(cursor);
    const firstThursday = new Date(date.getFullYear(), date.getMonth(), 1 + (4 - ((date.getDay() + 6) % 7)) + 7);
    const week = 1 + Math.floor((firstThursday.getTime() - new Date(date.getFullYear(), 0, 1).getTime()) / (7 * DAY));
    result.push({ label: `W${week}`, leftDay: calendarDayDiff(start, cursor) });
    cursor = addCalendarDays(cursor, 7);
  }
  return result;
}

export function dueStatus(issue: Issue, today: number, states: StateDef[]): 'overdue' | 'today' | 'future' | 'done' {
  const category = states.find((state) => state.id === issue.stateId)?.category;
  if (category === 'completed' || category === 'canceled') return 'done';
  if (issue.dueAt == null) return 'future';
  const diff = calendarDayDiff(today, issue.dueAt);
  return diff < 0 ? 'overdue' : diff === 0 ? 'today' : 'future';
}

export function barTitle(issue: Issue, state: StateDef | undefined, span: Span): string {
  const days = Math.max(1, calendarDayDiff(span.start, span.end) + 1);
  const status = state?.name ?? 'Issue';
  const estimate = issue.estimate != null ? ` · ${issue.estimate}pt` : '';
  const missing = span.missing === 'due' ? ' · due missing' : span.missing === 'start' ? ' · start missing' : '';
  return `${issue.identifier} ${issue.title} · ${status} · P${issue.priority}${estimate} · ${formatDay(span.start)} → ${formatDay(span.end)} (${days}d)${missing}`;
}

export function keyboardShiftDays(key: string, shiftKey: boolean): number | null {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  const direction = key === 'ArrowLeft' ? -1 : 1;
  return direction * (shiftKey ? 7 : 1);
}

export function validateTimelineDraft(title: string, start: string, due: string): string | null {
  if (!title.trim()) return 'Enter an issue title.';
  const startAt = dateFromInput(start);
  const dueAt = dateFromInput(due);
  if (startAt == null || dueAt == null) return 'Choose both a start and a due date.';
  if (startAt > dueAt) return 'Due must be on or after the start date.';
  return null;
}

export function dragTip(span: Span, days: number): string {
  return `${days > 0 ? '+' : ''}${days}d · ${formatDay(addCalendarDays(span.start, days))} → ${formatDay(addCalendarDays(span.end, days))}`;
}

export function initialScrollLeft(todayLeft: number, viewportWidth: number): number {
  return Math.max(0, todayLeft - viewportWidth / 3);
}

export function groupIssues(issues: Issue[], states: StateDef[]): Array<{ status: StateDef; issues: Issue[] }> {
  return states.slice().sort((a, b) => a.position - b.position).map((status) => ({
    status,
    issues: issues.filter((issue) => issue.stateId === status.id)
      .sort((a, b) => spanFor(a).start - spanFor(b).start),
  })).filter((group) => group.issues.length > 0);
}

export function TimelineView({ state, run, onOpen }: {
  state: DomainState;
  run: (command: Command) => Promise<boolean>;
  onOpen: (issueId: string) => void;
}) {
  const issues = useMemo(() => Object.values(state.issues), [state.issues]);
  const [today, setToday] = useState(() => startOfDay(Date.now()));
  const [pxPerDay, setPxPerDay] = useState<number>(26);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(dateInputValue(today));
  const [dueDate, setDueDate] = useState(dateInputValue(addCalendarDays(today, 4)));
  const [stateId, setStateId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; startX: number; days: number; pointerId: number; element: HTMLElement } | null>(null);
  const issuesRef = useRef(issues);
  issuesRef.current = issues;
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(startOfDay(Date.now())), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const { start, end } = useMemo(() => rangeFor(issues, today), [issues, today]);
  const dayCount = calendarDayDiff(start, end);
  const width = dayCount * pxPerDay;
  const todayLeft = calendarDayDiff(start, today) * pxPerDay;
  const weeks = useMemo(() => weeksBetween(start, end), [start, end]);
  const scheduled = issues.filter((issue) => issue.startAt != null || issue.dueAt != null);
  const needsDates = issues.filter((issue) => issue.startAt == null && issue.dueAt == null);
  const groups = useMemo(() => groupIssues(scheduled, state.workspace.states), [scheduled, state.workspace.states]);

  const jumpToToday = () => {
    const node = scrollRef.current;
    if (node) node.scrollLeft = initialScrollLeft(todayLeft, node.clientWidth);
  };
  useEffect(() => { jumpToToday(); }, [start, pxPerDay]);

  const shiftIssue = (issueId: string, days: number) => {
    const latest = issuesRef.current.find((item) => item.id === issueId);
    if (!latest || days === 0) return;
    void run({
      type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: {
        id: issueId, expectedVersion: latest.version,
        startAt: latest.startAt != null ? addCalendarDays(latest.startAt, days) : null,
        dueAt: latest.dueAt != null ? addCalendarDays(latest.dueAt, days) : null,
      },
    });
  };

  const create = () => {
    const problem = validateTimelineDraft(title, startDate, dueDate);
    if (problem) { setError(problem); return; }
    void run({
      type: 'issue.create', commandId: ulid(), actor: { type: 'user', id: 'local' },
      input: { title: title.trim(), startAt: dateFromInput(startDate)!, dueAt: dateFromInput(dueDate)!, stateId: stateId || undefined },
    });
    setTitle(''); setError(null);
  };

  const scheduleAll = () => {
    const monday = startOfWeek(today);
    const friday = addCalendarDays(monday, 4);
    for (const issue of needsDates) {
      void run({
        type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
        input: { id: issue.id, startAt: monday, dueAt: friday, expectedVersion: issue.version },
      });
    }
  };

  const zoom = (px: number) => {
    const node = scrollRef.current;
    const anchorDay = node ? calendarDayDiff(start, today) + node.scrollLeft / pxPerDay : calendarDayDiff(start, today);
    setPxPerDay(px);
    window.setTimeout(() => {
      if (node) node.scrollLeft = Math.max(0, anchorDay * px - node.clientWidth / 3);
    }, 0);
  };

  return (
    <div className="timeline-view" data-purlin-id="timeline-view">
      <div className="page-head">
        <div>
          <h1>Timeline</h1>
          <p>Plan across weeks. Drag a bar, or focus it and use ← / → (Shift for a week).</p>
        </div>
        <div className="assistant-status">
          <div className="timeline-zoom" aria-label="Timeline zoom">
            {ZOOMS.map((px, index) => (
              <button key={px} className={pxPerDay === px ? 'active' : ''} onClick={() => zoom(px)}>
                {['Month', 'Week', 'Day'][index]}
              </button>
            ))}
          </div>
          <button className="ghost" data-purlin-id="timeline-today" onClick={jumpToToday}>Today</button>
        </div>
      </div>

      <div className="timeline-legend" role="note">
        {state.workspace.states.slice().sort((a, b) => a.position - b.position).map((status) => (
          <span key={status.id}><i className="dot" style={{ background: status.color }} /> {status.name}</span>
        ))}
        <span><i className="legend-line" /> today</span>
        <span><i className="legend-dashed" /> missing date</span>
        <span className="muted">{pxPerDay}px = 1 day</span>
      </div>

      <form className="timeline-create" onSubmit={(event) => { event.preventDefault(); create(); }}>
        <label><span>New issue</span>
          <input data-purlin-id="timeline-create-title" value={title} onChange={(event) => { setTitle(event.target.value); setError(null); }} placeholder="What needs planning?" />
        </label>
        <label><span>State</span>
          <select data-purlin-id="timeline-create-state" value={stateId} onChange={(event) => setStateId(event.target.value)}>
            <option value="">Default</option>
            {state.workspace.states.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label><span>Start</span>
          <input data-purlin-id="timeline-create-start" type="date" value={startDate} max={dueDate || undefined} onChange={(event) => { setStartDate(event.target.value); setError(null); }} />
        </label>
        <label><span>Due</span>
          <input data-purlin-id="timeline-create-due" type="date" value={dueDate} min={startDate || undefined} onChange={(event) => { setDueDate(event.target.value); setError(null); }} />
        </label>
        <button data-purlin-id="timeline-create" type="submit">Create &amp; schedule</button>
        {error && <p className="timeline-error" role="alert">{error}</p>}
      </form>

      <div className="timeline-scroll" ref={scrollRef} role="region" aria-label="Issue timeline" tabIndex={0}>
        <div className="timeline-inner" style={{ width: 248 + width, '--px-day': `${pxPerDay}px` } as CSSProperties}>
          <div className="timeline-months">
            <div className="timeline-corner">Issue</div>
            <div className="timeline-month-track" style={{ width }}>
              <div className="timeline-weeks" aria-hidden="true">
                {weeks.map((week) => (
                  <span key={week.label + week.leftDay} style={{ left: week.leftDay * pxPerDay, width: 7 * pxPerDay }}>{week.label}</span>
                ))}
              </div>
              <div className="timeline-day-numbers" aria-hidden="true">
                {Array.from({ length: dayCount }, (_, offset) => {
                  const day = addCalendarDays(start, offset);
                  const date = new Date(day);
                  const weekend = date.getDay() === 0 || date.getDay() === 6;
                  return (
                    <span key={offset} className={weekend ? 'weekend' : ''} style={{ left: offset * pxPerDay, width: pxPerDay }}>
                      {pxPerDay >= 26 ? date.getDate() : date.getDay() === 1 ? date.getDate() : ''}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {groups.map(({ status, issues: groupIssuesList }) => {
            const isCollapsed = collapsed.has(status.id);
            const points = groupIssuesList.reduce((sum, issue) => sum + (issue.estimate ?? 0), 0);
            const spanDays = groupIssuesList.reduce((max, issue) => {
              const span = spanFor(issue);
              return Math.max(max, calendarDayDiff(span.start, span.end) + 1);
            }, 0);
            return (
              <div key={status.id}>
                <button
                  className="timeline-group-row"
                  aria-expanded={!isCollapsed}
                  onClick={() => setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(status.id)) next.delete(status.id); else next.add(status.id);
                    return next;
                  })}
                >
                  <span className="timeline-group-label" style={{ color: status.color }}>
                    <span className="dot" style={{ background: status.color }} />
                    {isCollapsed ? '▸' : '▾'} {status.name}
                    <span className="count">{groupIssuesList.length}</span>
                    {points > 0 && <span className="count">{points}pt</span>}
                    <span className="count">{spanDays}d</span>
                  </span>
                  <span className="timeline-track timeline-track-head" style={{ width }} />
                </button>
                {!isCollapsed && groupIssuesList.map((issue) => {
                  const span = spanFor(issue);
                  const days = Math.max(1, calendarDayDiff(span.start, span.end) + 1);
                  const left = calendarDayDiff(start, span.start) * pxPerDay;
                  const barWidth = days * pxPerDay;
                  const statusInfo = dueStatus(issue, today, state.workspace.states);
                  const dragging = dragId === issue.id;
                  const assignee = issue.assigneeId ? membersName(state, issue) : '';
                  return (
                    <div className="timeline-row" key={issue.id} data-purlin-id={`timeline-${issue.identifier}`}>
                      <button className="timeline-label" onClick={() => onOpen(issue.id)} title={issue.title}>
                        <span className="ident">{issue.identifier}</span>
                        <span className="timeline-label-title">{issue.title}</span>
                        {assignee && <span className="claim-badge">{assignee}</span>}
                        {issue.estimate != null && <span className="estimate">{issue.estimate}</span>}
                      </button>
                      <div className="timeline-track" style={{ width }}>
                        <div
                          className={`timeline-bar ${dragging ? 'dragging' : ''} ${span.missing ? 'partial' : ''} ${statusInfo}`}
                          role="button"
                          tabIndex={0}
                          aria-label={barTitle(issue, status, span)}
                          title={barTitle(issue, status, span)}
                          style={{ left, width: barWidth, background: status.color }}
                          onPointerDown={(event) => {
                            if (event.button !== 0) return;
                            event.currentTarget.setPointerCapture(event.pointerId);
                            dragRef.current = { id: issue.id, startX: event.clientX, days: 0, pointerId: event.pointerId, element: event.currentTarget };
                            setDragId(issue.id);
                          }}
                          onPointerMove={(event) => {
                            const current = dragRef.current;
                            if (!current || current.id !== issue.id) return;
                            const days = Math.round((event.clientX - current.startX) / pxPerDay);
                            if (days === current.days) return;
                            current.days = days;
                            current.element.style.transform = `translateX(${days * pxPerDay}px)`;
                            const tip = current.element.querySelector('.drag-tip');
                            if (tip) tip.textContent = dragTip(span, days);
                          }}
                          onPointerUp={() => {
                            const current = dragRef.current;
                            if (current) current.element.style.transform = '';
                            dragRef.current = null;
                            setDragId(null);
                            if (current && current.days !== 0) shiftIssue(issue.id, current.days);
                          }}
                          onPointerCancel={() => {
                            if (dragRef.current) dragRef.current.element.style.transform = '';
                            dragRef.current = null; setDragId(null);
                          }}
                          onLostPointerCapture={() => {
                            if (dragRef.current) dragRef.current.element.style.transform = '';
                            dragRef.current = null; setDragId(null);
                          }}
                          onKeyDown={(event) => {
                            if (dragRef.current && event.key === 'Escape') {
                              event.stopPropagation();
                              dragRef.current.element.style.transform = '';
                              dragRef.current = null; setDragId(null); return;
                            }
                            const days = keyboardShiftDays(event.key, event.shiftKey);
                            if (days != null) { event.preventDefault(); shiftIssue(issue.id, days); return; }
                            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(issue.id); }
                          }}
                        >
                          <span>{issue.identifier}</span>
                          <small>{days}d · {formatDay(issue.dueAt ?? span.end)}{span.missing ? ' ?' : ''}{statusInfo === 'overdue' ? ' · late' : ''}</small>
                          {dragging && <span className="drag-tip">{dragTip(span, 0)}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}

          <div className="timeline-today" style={{ left: 248 + todayLeft }} aria-hidden="true"><span>Today</span></div>
        </div>
      </div>

      {needsDates.length > 0 && (
        <section className="unscheduled">
          <div className="ai-head">Needs dates <span className="muted">{needsDates.length}</span>
            <button className="ghost" data-purlin-id="timeline-schedule-all" onClick={scheduleAll}>Schedule all this week</button>
          </div>
          {needsDates.map((issue) => (
            <div className="unscheduled-row" key={issue.id}>
              <button className="ghost" onClick={() => onOpen(issue.id)}><span className="ident">{issue.identifier}</span> {issue.title}</button>
              <button onClick={() => {
                const monday = startOfWeek(today);
                void run({
                  type: 'issue.update', commandId: ulid(), actor: { type: 'user', id: 'local' },
                  input: { id: issue.id, startAt: monday, dueAt: addCalendarDays(monday, 4), expectedVersion: issue.version },
                });
              }}>This week</button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function membersName(state: DomainState, issue: Issue): string {
  const claim = state.claims[issue.id];
  return claim ? claim.agentId.slice(0, 12) : (issue.assigneeId ?? '').slice(0, 12);
}
