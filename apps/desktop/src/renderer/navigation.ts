import type { GuideDestination } from './guide';

/** Small interface: callers only see this state shape and five actions. */
export type View = GuideDestination | 'assistant' | 'profile' | 'inbox' | 'cycles' | 'triage' | 'memory' | 'changes' | 'chat';

export interface NavigationState {
  view: View;
  activeBoardId: string | null;
  selectedId: string | null;
}

export const initialNavigation: NavigationState = {
  view: 'issues',
  activeBoardId: null,
  selectedId: null,
};

export type NavigationAction =
  | { type: 'navigate'; view: View }
  | { type: 'openIssue'; id: string }
  | { type: 'openBoard'; id: string }
  | { type: 'closeDetail' }
  | { type: 'reset' };

/**
 * Large implementation behind the small interface: the old App.tsx `go()` helper
 * quietly cleared activeBoardId, and every issue deep link paired it with a
 * selectedId write. Keeping those transitions together is what lets the detail
 * panel (gated by `selected && !activeBoard`) open reliably after leaving a board.
 */
export function navigationReducer(state: NavigationState, action: NavigationAction): NavigationState {
  switch (action.type) {
    case 'navigate':
      return { ...state, view: action.view, activeBoardId: null };
    case 'openIssue':
      return { ...state, activeBoardId: null, selectedId: action.id };
    case 'openBoard':
      return { ...state, activeBoardId: action.id, selectedId: null };
    case 'closeDetail':
      return { ...state, selectedId: null };
    case 'reset':
      return initialNavigation;
  }
}
