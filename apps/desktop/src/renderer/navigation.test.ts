import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { initialNavigation, navigationReducer, type NavigationState, type View } from './navigation';

const navigate = (state: NavigationState, view: View) => navigationReducer(state, { type: 'navigate', view });

describe('navigation reducer', () => {
  it('starts on issues with no board and no open issue', () => {
    expect(initialNavigation).toEqual({ view: 'issues', activeBoardId: null, selectedId: null });
  });

  it('navigate away from a board clears activeBoardId so a later openIssue shows detail', () => {
    const onBoard = navigationReducer(initialNavigation, { type: 'openBoard', id: 'board-1' });
    expect(onBoard).toEqual({ view: 'issues', activeBoardId: 'board-1', selectedId: null });

    const away = navigate(onBoard, 'decisions');
    expect(away.activeBoardId).toBeNull();

    const detail = navigationReducer(away, { type: 'openIssue', id: 'issue-1' });
    expect(detail).toEqual({ view: 'decisions', activeBoardId: null, selectedId: 'issue-1' });
    expect(detail.selectedId).toBe('issue-1');
    expect(detail.activeBoardId).toBeNull();
  });

  it('openBoard sets the board and clears the selected issue', () => {
    const withDetail = navigationReducer(initialNavigation, { type: 'openIssue', id: 'issue-1' });
    const opened = navigationReducer(withDetail, { type: 'openBoard', id: 'board-2' });
    expect(opened).toEqual({ view: 'issues', activeBoardId: 'board-2', selectedId: null });
  });

  it('navigate clears the board without dropping a selected issue', () => {
    const opened = navigationReducer(initialNavigation, { type: 'openBoard', id: 'board-1' });
    const withDetail = navigationReducer(opened, { type: 'openIssue', id: 'issue-1' });
    expect(navigate(withDetail, 'settings')).toEqual({ view: 'settings', activeBoardId: null, selectedId: 'issue-1' });
  });

  it('closeDetail only clears the selected issue', () => {
    const withDetail = navigationReducer(initialNavigation, { type: 'openIssue', id: 'issue-1' });
    expect(navigationReducer(withDetail, { type: 'closeDetail' })).toEqual({
      view: 'issues', activeBoardId: null, selectedId: null,
    });
    const onBoard = navigationReducer(withDetail, { type: 'openBoard', id: 'board-1' });
    expect(navigationReducer(onBoard, { type: 'closeDetail' })).toEqual({
      view: 'issues', activeBoardId: 'board-1', selectedId: null,
    });
  });

  it('reset returns the exact initial state', () => {
    const moved = navigationReducer(initialNavigation, { type: 'openIssue', id: 'issue-1' });
    expect(navigationReducer(moved, { type: 'reset' })).toBe(initialNavigation);
  });

  it('is deterministic and never mutates the input state', () => {
    const original = navigationReducer(initialNavigation, { type: 'openBoard', id: 'board-1' });
    const snapshot = { ...original };
    const first = navigationReducer(original, { type: 'navigate', view: 'queue' });
    const second = navigationReducer(original, { type: 'navigate', view: 'queue' });
    expect(first).toEqual(second);
    expect(first).not.toBe(original);
    expect(original).toEqual(snapshot);
  });
});

describe('App.tsx navigation wiring', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');

  it('drives navigation through the reducer instead of three view state hooks', () => {
    expect(app).toContain('useReducer(navigationReducer, initialNavigation)');
    expect(app).not.toContain('useState<View>(');
    expect(app).not.toContain('const go = useCallback');
    expect(app).not.toContain('setActiveBoardId(');
    expect(app).not.toContain('setSelectedId(');
  });

  it('keeps every stable data-purlin-id hook', () => {
    expect(app.match(/data-purlin-id/g)?.length).toBeGreaterThanOrEqual(54);
    expect(app).toContain('data-purlin-id="nav-chat"');
  });
});
