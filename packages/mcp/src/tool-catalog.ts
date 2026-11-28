import type { Scope } from './auth.js';

/**
 * The single registered-tool list for the MCP agent surface. HTTP scope checks
 * and the `permissions` CLI output are both derived from this table, so a new
 * tool cannot silently become callable with a read token or disappear from the
 * documented surface. Human-only tools carry their natural scope but are
 * rejected at the HTTP boundary before any bearer token is considered.
 */
export type ToolCategory = 'read' | 'issues' | 'docs' | 'boards' | 'human' | 'propose';

export interface ToolSpec {
  readonly name: string;
  readonly scope: Scope;
  readonly category: ToolCategory;
  readonly humanOnly: boolean;
  readonly proposeOnly: boolean;
}

const read = (name: string, humanOnly = false): ToolSpec => ({ name, scope: 'read', category: humanOnly ? 'human' : 'read', humanOnly, proposeOnly: false });
const issue = (name: string, proposeOnly = false, humanOnly = false): ToolSpec => ({
  name, scope: 'write:issues', category: humanOnly ? 'human' : proposeOnly ? 'propose' : 'issues', humanOnly, proposeOnly,
});
const doc = (name: string): ToolSpec => ({ name, scope: 'write:docs', category: 'docs', humanOnly: false, proposeOnly: false });
const board = (name: string): ToolSpec => ({ name, scope: 'write:boards', category: 'boards', humanOnly: false, proposeOnly: false });

/** Mirrors registration order in tools.ts; the catalog test asserts they match exactly. */
export const MCP_TOOLS: readonly ToolSpec[] = [
  read('workspace_brief'),
  read('list_issues'),
  read('list_triage'),
  read('get_issue'),
  read('search'),
  read('list_projects'),
  read('read_board'),
  read('get_decision'),
  read('sync_status'),
  issue('create_issue'),
  issue('triage_issue', false, true),
  issue('update_issue'),
  issue('add_comment'),
  issue('link_entities'),
  doc('log_decision'),
  doc('create_doc'),
  board('create_frame'),
  issue('claim_issue'),
  issue('heartbeat'),
  issue('release_issue'),
  read('list_ready'),
  read('get_work_context'),
  read('list_memory'),
  issue('propose_memory', true),
  read('get_guidance'),
  issue('write_handoff'),
  read('list_decisions_pending'),
  issue('resolve_conflict'),
  issue('approve_change', false, true),
  issue('answer_elicitation', false, true),
  read('get_elicitation'),
  issue('revert_approval', false, true),
  read('list_cycles'),
  issue('create_cycle', true),
  issue('activate_cycle', false, true),
  read('list_agents'),
  issue('agent_status'),
  issue('comment_on_frame'),
  issue('create_poll'),
  issue('vote_poll'),
  issue('request_review'),
  issue('decide_review', false, true),
  issue('create_meeting'),
  issue('add_meeting_note'),
  read('list_activity'),
  issue('log_agent_activity'),
  issue('set_agent_plan'),
  read('list_agent_activity'),
  read('list_recipes', true),
  issue('save_recipe', false, true),
];

const BY_NAME = new Map(MCP_TOOLS.map((tool) => [tool.name, tool]));

export function toolSpec(name: string): ToolSpec | undefined {
  return BY_NAME.get(name);
}

export function requiredScope(name: string): Scope {
  return BY_NAME.get(name)?.scope ?? 'read';
}

const LABELS: Record<ToolCategory, string> = {
  read: 'read',
  issues: 'write:issues',
  docs: 'write:docs',
  boards: 'write:boards',
  human: 'human-only in UI',
  propose: 'propose-only',
};

/** Generated from MCP_TOOLS so every registered tool is documented exactly once. */
export function permissionLines(): string[] {
  const categories: ToolCategory[] = ['read', 'issues', 'docs', 'boards', 'human', 'propose'];
  const lines = categories.map((category) => {
    const names = MCP_TOOLS.filter((tool) => tool.category === category).map((tool) => tool.name);
    const suffix = category === 'propose' ? ' (requires write:issues; returns a proposal for human approval)' : '';
    return `${LABELS[category]}: ${names.join(', ')}${suffix}`;
  });
  lines.push('admin: not a real scope');
  return lines;
}
