export type GuideDestination =
  | 'issues' | 'kanban' | 'timeline' | 'decisions' | 'boards' | 'queue' | 'agents' | 'settings' | 'meetings' | 'profile';

export type GuideAnswer = {
  id: string;
  title: string;
  keywords: string[];
  answer: string;
  steps: string[];
  view?: GuideDestination;
  actions?: string[];
};

/** Curated to shipped features only. Never loaded from docs that describe unimplemented work. */
export const GUIDE: GuideAnswer[] = [
  {
    id: 'create-issue',
    title: 'Create and edit issues',
    keywords: ['create', 'new', 'add', 'issue', 'task', 'quick', 'title', 'description'],
    answer: 'The issue list is the home for work. Press C or use the Create field, then open a row to edit its details.',
    steps: ['Open Issues', 'Press C or type in the Create field', 'Select the row to add a description, state, priority and assignee'],
    view: 'issues',
    actions: ['Open Issues'],
  },
  {
    id: 'kanban',
    title: 'Move work across states',
    keywords: ['kanban', 'board', 'drag', 'state', 'status', 'todo', 'progress', 'column'],
    answer: 'The Board view is a real set of workflow states, not a saved filter. Drag a card into another column to change its state.',
    steps: ['Open Board', 'Drag a card to a new column', 'Use + in a column header to create an issue directly there'],
    view: 'kanban',
    actions: ['Open Board'],
  },
  {
    id: 'timeline',
    title: 'Plan work on a timeline',
    keywords: ['timeline', 'date', 'due', 'start', 'schedule', 'roadmap', 'plan', 'drag', 'week'],
    answer: 'Timeline shows scheduled issues as bars from start to due date. Drag a bar left or right to reschedule both dates; the red line is today.',
    steps: ['Open Timeline', 'Drag a bar to shift its dates', 'Use Schedule this week for issues with no dates'],
    view: 'timeline',
    actions: ['Open Timeline'],
  },
  {
    id: 'labels-estimates',
    title: 'Labels, estimates and filters',
    keywords: ['label', 'tag', 'estimate', 'point', 'filter', 'priority', 'search', 'find'],
    answer: 'Each issue can carry labels, an estimate and a due date. The issue list filters by state, priority and label; Ctrl K searches everything.',
    steps: ['Open an issue to set labels and an estimate', 'Use the filters above the issue list', 'Press Ctrl K to search issues, decisions and boards'],
    view: 'issues',
    actions: ['Open Issues'],
  },
  {
    id: 'sub-issues',
    title: 'Break work down and link issues',
    keywords: ['sub', 'child', 'parent', 'relation', 'blocks', 'blocked', 'link', 'dependency', 'duplicate'],
    answer: 'Inside an issue you can add sub-issues and typed relations such as blocks, relates to and duplicates. Related issues open with one click.',
    steps: ['Open an issue', 'Add a sub-issue under Sub-issues', 'Link another issue from Relations'],
    view: 'issues',
    actions: ['Open Issues'],
  },
  {
    id: 'whiteboard',
    title: 'Whiteboards, presenting and PDF export',
    keywords: ['whiteboard', 'board', 'excalidraw', 'canvas', 'present', 'slide', 'deck', 'pdf', 'export', 'frame'],
    answer: 'Whiteboards are Excalidraw canvases. Named frames become slides; present to a second window or export the deck as a PDF.',
    steps: ['Open Whiteboards', 'Draw frames and name them', 'Use Present or Export PDF in the board bar'],
    view: 'boards',
    actions: ['Open Whiteboards'],
  },
  {
    id: 'ai-proposals',
    title: 'AI proposals stay proposal-only',
    keywords: ['ai', 'assistant', 'acceptance', 'criteria', 'summarize', 'rewrite', 'cloud', 'egress', 'provider', 'ollama', 'key'],
    answer: 'The Assistant panel in an issue drafts acceptance criteria, rewrites descriptions or splits work. Nothing is applied until you press Apply. Cloud calls light up the egress badge.',
    steps: ['Open an issue', 'Scroll to Assistant', 'Choose an action, review the draft, then Apply or dismiss'],
    view: 'issues',
    actions: ['Open Issues'],
  },
  {
    id: 'agents-claim',
    title: 'How agents claim and hand off work',
    keywords: ['agent', 'claim', 'handoff', 'heartbeat', 'release', 'session', 'mcp', 'worker', 'codex', 'claude'],
    answer: 'External agents connect over MCP. They call claim_issue before working, heartbeat to stay live, write_handoff when done, then release_issue. Claims are atomic and expire after 90 seconds in the roster.',
    steps: ['Open Agents to see the live roster', 'Agents call get_work_context at session start', 'Agents call claim_issue, heartbeat, write_handoff and release_issue'],
    view: 'agents',
    actions: ['Open Agents'],
  },
  {
    id: 'decision-queue',
    title: 'Decision queue and approvals',
    keywords: ['queue', 'approval', 'approve', 'reject', 'decision', 'blocked', 'conflict', 'waiting', 'human'],
    answer: 'The Decision queue lists agent status-change proposals, sync conflicts and blocked agents. Approve or reject a proposal there; only then is the issue changed.',
    steps: ['Open Decision queue', 'Review the proposed patch', 'Approve, reject or resolve a conflict'],
    view: 'queue',
    actions: ['Open Decision queue'],
  },
  {
    id: 'agent-status',
    title: 'Report that an agent is blocked',
    keywords: ['blocked', 'status', 'agent_status', 'stuck', 'help', 'question', 'presence'],
    answer: 'An agent can publish its state with agent_status using idle, working, blocked or done. Blocked agents appear at the top of the Decision queue until they clear the block.',
    steps: ['Agent calls agent_status with state blocked and a message', 'Human sees it in Decision queue', 'Agent calls agent_status again when unblocked'],
    view: 'queue',
    actions: ['Open Decision queue'],
  },
  {
    id: 'account',
    title: 'Lock and unlock the workspace',
    keywords: ['login', 'signup', 'password', 'account', 'lock', 'unlock', 'sign in', 'first run', 'logout'],
    answer: 'On first run you can create a local account or continue without one. Lock re-hides all workspace data until you sign in again; the password is hashed on this device.',
    steps: ['Use Lock in the top bar', 'Sign in with the local account', 'Use Settings to change local/cloud boundaries'],
    view: 'settings',
    actions: ['Open Settings'],
  },
  {
    id: 'team-hub',
    title: 'Optional team sync',
    keywords: ['team', 'hub', 'sync', 'pair', 'token', 'url', 'remote', 'shared'],
    answer: 'Solo mode needs no setup. Team mode is opt-in: run the hub, then paste its URL and pairing token in Settings. Nothing is discovered automatically.',
    steps: ['Open Settings', 'Enable the team hub', 'Paste the URL and pairing token, then Sync now'],
    view: 'settings',
    actions: ['Open Settings'],
  },
  {
    id: 'polls',
    title: 'Poll the team',
    keywords: ['poll', 'vote', 'option', 'choose', 'decision', 'opinion'],
    answer: 'Polls collect one vote per person or agent on up to eight options. From the Guide you can vote on an open poll; results update immediately.',
    steps: ['Open the Guide and ask for a poll', 'Choose an option on the A2UI card', 'Open the issue to see the full result'],
    view: 'issues',
    actions: ['Open Issues'],
  },
  {
    id: 'reviews',
    title: 'Request and decide reviews',
    keywords: ['review', 'approve', 'changes', 'feedback', 'signoff', 'check'],
    answer: 'A review asks a named human to approve an issue or request changes. Reviews appear in the Decision queue; agents cannot approve their own work.',
    steps: ['Open an issue and request a review', 'Reviewer opens the Decision queue', 'Approve or request changes with a note'],
    view: 'queue',
    actions: ['Open Decision queue'],
  },
  {
    id: 'meetings',
    title: 'Schedule meetings and keep notes',
    keywords: ['meeting', 'schedule', 'calendar', 'time', 'agenda', 'notes', 'standup', 'sync'],
    answer: 'Meetings are local events with a start, end, optional issue link and a notes field. Nothing is written to an external calendar.',
    steps: ['Open Meetings', 'Add a title, start and end time', 'Write notes during or after the meeting'],
    view: 'meetings',
    actions: ['Open Meetings'],
  },
  {
    id: 'keys',
    title: 'Keyboard shortcuts',
    keywords: ['shortcut', 'keyboard', 'keys', 'ctrl', 'escape', 'quick', 'search', 'palette'],
    answer: 'C focuses quick create, Ctrl K opens the command palette, Escape closes an open panel or issue.',
    steps: ['Press C to create an issue', 'Press Ctrl K to search or jump', 'Press Escape to close'],
  },
];

const STOP_WORDS = new Set(['how', 'do', 'i', 'to', 'a', 'the', 'of', 'in', 'for', 'and', 'or', 'is', 'it', 'my', 'me', 'with', 'on', 'see']);

export function findGuideAnswer(query: string): GuideAnswer | null {
  const tokens = (query.toLowerCase().match(/[a-z0-9_]+/g) ?? []).filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
  if (!tokens.length) return null;
  let best: GuideAnswer | null = null;
  let bestScore = 0;
  for (const entry of GUIDE) {
    let score = 0;
    const titleWords = entry.title.toLowerCase().split(/[^a-z0-9_]+/);
    for (const token of tokens) {
      if (entry.keywords.includes(token)) score += 3;
      else if (token.length >= 3 && entry.keywords.some((keyword) => keyword.startsWith(token))) score += 2;
      if (entry.id.includes(token)) score += 2;
      if (titleWords.includes(token)) score += 2;
    }
    if (score > bestScore) { best = entry; bestScore = score; }
  }
  return bestScore >= 3 ? best : null;
}

export function guideExcerpt(answer: GuideAnswer): string {
  return `${answer.title}\n${answer.answer}\n${answer.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}`;
}

export const GUIDE_SUGGESTIONS = [
  'How do I create an issue?',
  'How do I plan dates on the timeline?',
  'How do agents claim work?',
  'How do I see blocked agents?',
];
