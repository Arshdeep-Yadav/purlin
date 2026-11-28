import type { AgentActivity, AgentActivityKind, AgentPlanStep } from '@purlin/core';

/** Distinct, human-facing labels for every typed activity kind. */
export const ACTIVITY_LABELS: Record<AgentActivityKind, string> = {
  thought: 'Thinking',
  elicitation: 'Needs your answer',
  action: 'Action',
  result: 'Result',
  error: 'Error',
  response: 'Response',
};

export const ACTIVITY_FEED_LIMIT = 50;
export const PLAN_STEP_LIMIT = 12;

export function visibleActivities(rows: AgentActivity[]): AgentActivity[] {
  return [...rows]
    .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
    .slice(0, ACTIVITY_FEED_LIMIT);
}

export function visiblePlan(steps: AgentPlanStep[]): AgentPlanStep[] {
  return [...steps]
    .sort((a, b) => a.stepIndex - b.stepIndex)
    .slice(0, PLAN_STEP_LIMIT);
}

/** Plain relative age for roster/queue badges — no fake liveness claim. */
export function heartbeatAgeLabel(updatedAt: number, now = Date.now()): string {
  if (!Number.isFinite(updatedAt)) return 'unknown';
  const age = Math.max(0, now - updatedAt);
  if (age < 60_000) return 'just now';
  const minutes = Math.floor(age / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const HANDOFF_FIELD_LIMIT = 500;

/** Copy an agent-ready prompt without a registration form or a save step. */
export function handoffToPrompt(handoff: {
  identifier?: string; title?: string; tried?: string; failed?: string;
  next?: string; openQuestions?: string;
}): string {
  const header = [handoff.identifier, handoff.title].filter(Boolean).join(' ').trim();
  const field = (label: string, value: string | undefined) => value?.trim()
    ? `${label}: ${value.trim().slice(0, HANDOFF_FIELD_LIMIT)}` : '';
  const lines = [header, field('Tried', handoff.tried), field('Failed', handoff.failed),
    field('Next', handoff.next), field('Open questions', handoff.openQuestions)]
    .filter(Boolean);
  return lines.join('\n');
}
