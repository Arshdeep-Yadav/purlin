import { MY_WORK, type IssueFilter, type SavedView } from './views';

/** Small interface: App.tsx only knows these four helpers, never localStorage. */
const FILTER_KEY = 'purlin.current-filter';

type Preset = SavedView | IssueFilter | 'my-work';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function presetFilter(preset: Preset): IssueFilter {
  if (preset === 'my-work') return MY_WORK.filter;
  return 'filter' in preset ? preset.filter : preset;
}

export function applyPreset(state: IssueFilter, preset: Preset): IssueFilter {
  return { ...state, ...presetFilter(preset) };
}

export function clearFilter(_state: IssueFilter): IssueFilter {
  return { state: 'all', priority: 'all', label: 'all', assignee: 'all' };
}

function activeStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function defaultFilter(): IssueFilter {
  return clearFilter({ state: 'all', priority: 'all', label: 'all' });
}

function fromRaw(raw: string | null): IssueFilter {
  if (!raw) return defaultFilter();
  try {
    const parsed = JSON.parse(raw) as Partial<IssueFilter>;
    return {
      state: typeof parsed.state === 'string' ? parsed.state : 'all',
      priority: typeof parsed.priority === 'string' ? parsed.priority : 'all',
      label: typeof parsed.label === 'string' ? parsed.label : 'all',
      assignee: typeof parsed.assignee === 'string' ? parsed.assignee : 'all',
    };
  } catch {
    return defaultFilter();
  }
}

/** Persisted filter survives reloads; no loading screen is needed to restore it. */
export function filterFromStorage(storage?: StorageLike): IssueFilter {
  const store = activeStorage(storage);
  try {
    return fromRaw(store?.getItem(FILTER_KEY) ?? null);
  } catch {
    return defaultFilter();
  }
}

export function persistFilter(filter: IssueFilter, storage?: StorageLike): void {
  const store = activeStorage(storage);
  try {
    store?.setItem(FILTER_KEY, JSON.stringify(filter));
  } catch {
    // Private browsing can block storage; filters still work in memory.
  }
}
