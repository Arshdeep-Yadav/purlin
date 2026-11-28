import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Issue, StateDef } from '@purlin/core';
import {
  addCalendarDays, barTitle, calendarDayDiff, dateFromInput, dateInputValue, dragTip, dueStatus,
  formatDay, groupIssues, initialScrollLeft, keyboardShiftDays, rangeFor, spanFor,
  startOfDay, startOfWeek, validateTimelineDraft, weeksBetween,
} from './Timeline.js';

const states: StateDef[] = [
  { id: 's1', teamId: 't', name: 'Backlog', category: 'unstarted', color: '#888', position: 0 },
  { id: 's2', teamId: 't', name: 'In Progress', category: 'started', color: '#fc0', position: 1 },
  { id: 's3', teamId: 't', name: 'Done', category: 'completed', color: '#0c0', position: 2 },
];

function issue(patch: Partial<Issue> = {}): Issue {
  return {
    id: 'i1', workspaceId: 'w', teamId: 't', projectId: null, number: 1, identifier: 'PUR-1',
    title: 'Plan the work', description: '', stateId: 's1', priority: 0,
    assigneeId: null, creatorId: 'local', cycleId: null, moduleId: null, parentId: null,
    sortOrder: '00000001', version: 1, labels: [], estimate: 3,
    triage: false, snoozedUntil: null,
    startAt: null, dueAt: null, createdAt: new Date(2026, 10, 20).getTime(),
    updatedAt: new Date(2026, 10, 20).getTime(), ...patch,
  };
}

describe('calendar-safe timeline helpers', () => {
  it('counts calendar days, not fixed 24-hour blocks', () => {
    const before = new Date(2026, 2, 7).getTime();
    const after = new Date(2026, 2, 9).getTime();
    expect(calendarDayDiff(before, after)).toBe(2);
    expect(addCalendarDays(before, 1)).toBe(new Date(2026, 2, 8).getTime());
    expect(startOfDay(before)).toBe(before);
  });

  it('snaps to Monday for working-week scheduling', () => {
    expect(startOfWeek(new Date(2026, 10, 27).getTime())).toBe(new Date(2026, 10, 23).getTime());
  });

  it('marks one-sided dates as partial instead of inventing an endpoint', () => {
    const start = new Date(2026, 10, 21).getTime();
    const due = new Date(2026, 10, 25).getTime();
    expect(spanFor(issue({ startAt: start, dueAt: due })).missing).toBeNull();
    expect(spanFor(issue({ startAt: start })).missing).toBe('due');
    expect(spanFor(issue({ dueAt: due })).missing).toBe('start');
    expect(spanFor(issue()).missing).toBeNull();
  });

  it('builds a Monday-aligned range and week ticks', () => {
    const today = new Date(2026, 10, 27).getTime();
    const range = rangeFor([issue({ dueAt: new Date(2026, 11, 24).getTime() })], today);
    expect(startOfWeek(range.start)).toBe(range.start);
    const weeks = weeksBetween(range.start, range.end);
    expect(weeks.length).toBeGreaterThan(2);
    expect(weeks[0]!.label).toMatch(/^W\d+$/);
    expect(weeks[1]!.leftDay - weeks[0]!.leftDay).toBe(7);
  });

  it('reports overdue, today, future and completed states from existing data', () => {
    const today = new Date(2026, 10, 27).getTime();
    expect(dueStatus(issue({ dueAt: new Date(2026, 10, 20).getTime() }), today, states)).toBe('overdue');
    expect(dueStatus(issue({ dueAt: today }), today, states)).toBe('today');
    expect(dueStatus(issue({ dueAt: new Date(2026, 11, 1).getTime() }), today, states)).toBe('future');
    expect(dueStatus(issue({ stateId: 's3', dueAt: new Date(2026, 10, 20).getTime() }), today, states)).toBe('done');
  });

  it('builds a snapped drag tooltip without re-rendering the row', () => {
    const span = spanFor(issue({ startAt: new Date(2026, 10, 21).getTime(), dueAt: new Date(2026, 10, 25).getTime() }));
    expect(dragTip(span, 3)).toContain('+3d');
    expect(dragTip(span, -1)).toContain('-1d');
  });

  it('describes bars honestly and maps keyboard rescheduling', () => {
    const start = new Date(2026, 10, 21).getTime();
    const title = barTitle(issue({ startAt: start }), states[0], spanFor(issue({ startAt: start })));
    expect(title).toContain('due missing');
    expect(keyboardShiftDays('ArrowRight', false)).toBe(1);
    expect(keyboardShiftDays('ArrowLeft', true)).toBe(-7);
    expect(keyboardShiftDays('Enter', false)).toBeNull();
  });

  it('validates the create draft and scrolls to today', () => {
    expect(validateTimelineDraft('Task', '2026-11-21', '2026-11-25')).toBeNull();
    expect(validateTimelineDraft('Task', '2026-11-25', '2026-11-21')).toMatch(/after/);
    expect(validateTimelineDraft('', '2026-11-21', '2026-11-25')).toMatch(/title/);
    expect(initialScrollLeft(1000, 800)).toBe(1000 - 800 / 3);
    expect(initialScrollLeft(100, 800)).toBe(0);
  });

  it('orders groups like the Board and formats input dates', () => {
    const grouped = groupIssues([
      issue({ id: 'a', stateId: 's2' }),
      issue({ id: 'b', stateId: 's1' }),
    ], states);
    expect(grouped.map((group) => group.status.id)).toEqual(['s1', 's2']);
    const day = new Date(2026, 0, 15).getTime();
    expect(dateFromInput(dateInputValue(day))).toBe(day);
    expect(formatDay(day)).toBeTruthy();
  });

  it('keeps the create and scheduling controls discoverable', () => {
    const source = readFileSync(new URL('./Timeline.tsx', import.meta.url), 'utf8');
    expect(source).toContain('data-purlin-id="timeline-create-title"');
    expect(source).toContain('data-purlin-id="timeline-today"');
    expect(source).toContain('data-purlin-id="timeline-schedule-all"');
  });
});
