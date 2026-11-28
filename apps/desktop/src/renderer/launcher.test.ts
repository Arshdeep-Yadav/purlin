import { describe, expect, it } from 'vitest';
import { commandActions } from './launcher';

describe('command launcher', () => {
  it('lists navigation, capture and approval actions', () => {
    const actions = commandActions('', true);
    const ids = actions.map((action) => action.id);
    expect(ids).toContain('go:issues');
    expect(ids).toContain('go:inbox');
    expect(ids).toContain('create:issue');
    expect(ids).toContain('approve:next');
    expect(ids.indexOf('create:issue')).toBeLessThan(ids.indexOf('go:settings'));
  });

  it('hides the approval action when nothing is pending', () => {
    expect(commandActions('', false).some((action) => action.id === 'approve:next')).toBe(false);
  });

  it('does not promise an autonomous approval from the launcher', () => {
    const approve = commandActions('', true).find((action) => action.id === 'approve:next');
    expect(approve?.label.toLowerCase()).not.toMatch(/^approve /);
  });

  it('filters by label and keeps results deterministic', () => {
    const cycle = commandActions('cycle', true).map((action) => action.id);
    expect(cycle).toEqual(['go:cycles']);
    expect(commandActions('CYCLE', true).map((action) => action.id)).toEqual(cycle);
    expect(commandActions('zzzz', true)).toEqual([]);
  });
});
