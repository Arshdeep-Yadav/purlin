import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { applyPreset, clearFilter, filterFromStorage, persistFilter } from './issueFilter';
import { MY_WORK, type IssueFilter } from './views';

interface MemoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function memoryStorage(): MemoryStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
  };
}

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

describe('issue filter helpers', () => {
  it('My work preset sets state=open and assignee=me', () => {
    const applied = applyPreset({ state: 'all', priority: 'all', label: 'all' }, MY_WORK);
    expect(applied.state).toBe('open');
    expect(applied.assignee).toBe('me');
    expect(applied.priority).toBe('all');
    expect(applied.label).toBe('all');
    expect(applyPreset(clearFilter({ state: 'all', priority: 'all', label: 'all' }), MY_WORK.filter)).toEqual(applied);
  });

  it('clear resets every field', () => {
    const preset = applyPreset({ state: 'all', priority: 'all', label: 'all', assignee: 'all' }, MY_WORK);
    expect(clearFilter(preset)).toEqual({ state: 'all', priority: 'all', label: 'all', assignee: 'all' });
    expect(preset.state).toBe('open');
  });

  it('round-trips the current filter through storage', () => {
    const storage = memoryStorage();
    const filter: IssueFilter = { state: 'open', priority: '1', label: 'agent', assignee: 'me' };
    persistFilter(filter, storage);
    expect(filterFromStorage(storage)).toEqual(filter);
  });

  it('falls back to an all-filter when storage is unavailable or corrupt', () => {
    const storage = memoryStorage();
    storage.setItem('purlin.current-filter', '{not json');
    expect(filterFromStorage(storage)).toEqual({ state: 'all', priority: 'all', label: 'all', assignee: 'all' });
  });
});

describe('App.tsx filter wiring', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');

  it('uses one filter state plus the issueFilter helpers', () => {
    expect(app).toContain('useState<IssueFilter>(filterFromStorage)');
    expect(app).toContain('persistFilter(currentFilter)');
    expect(app).toContain('applyPreset(currentFilter, MY_WORK)');
    expect(app).toContain('clearFilter(currentFilter)');
    for (const oldHook of ['setFilterState(', 'setFilterPriority(', 'setFilterLabel(', 'setAssigneeFilter(', 'loadCurrentFilter()', 'saveCurrentFilter(']) {
      expect(app).not.toContain(oldHook);
    }
  });
});
