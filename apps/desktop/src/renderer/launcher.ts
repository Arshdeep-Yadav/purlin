export interface CommandAction {
  id: string;
  label: string;
  /** Where the action lands: a view name, 'my-work' filter, or 'create'. */
  target: string;
}

/**
 * The bounded action vocabulary for the `>` launcher mode. Navigation and a
 * small set of named actions — never free-form text or autonomous writes.
 */
const ACTIONS: CommandAction[] = [
  { id: 'create:issue', label: 'Create issue (c)', target: 'create' },
  { id: 'approve:next', label: 'Open approval queue', target: 'queue' },
  { id: 'go:my-work', label: 'Go to My work', target: 'my-work' },
  { id: 'go:issues', label: 'Go to Issues', target: 'issues' },
  { id: 'go:kanban', label: 'Go to Board', target: 'kanban' },
  { id: 'go:timeline', label: 'Go to Timeline', target: 'timeline' },
  { id: 'go:cycles', label: 'Go to Cycles', target: 'cycles' },
  { id: 'go:inbox', label: 'Go to Inbox', target: 'inbox' },
  { id: 'go:queue', label: 'Go to Decision queue', target: 'queue' },
  { id: 'go:boards', label: 'Go to Whiteboards', target: 'boards' },
  { id: 'go:agents', label: 'Go to Agents', target: 'agents' },
  { id: 'go:meetings', label: 'Go to Meetings', target: 'meetings' },
  { id: 'go:decisions', label: 'Go to Decisions', target: 'decisions' },
  { id: 'go:guide', label: 'Go to Guide', target: 'guide' },
  { id: 'go:profile', label: 'Go to Profile', target: 'profile' },
  { id: 'go:settings', label: 'Go to Settings', target: 'settings' },
];

export function commandActions(query: string, pendingApproval: boolean): CommandAction[] {
  const needle = query.trim().toLowerCase();
  return ACTIONS.filter((action) => {
    if (action.id === 'approve:next' && !pendingApproval) return false;
    if (!needle) return true;
    return action.label.toLowerCase().includes(needle) || action.id.includes(needle);
  });
}
