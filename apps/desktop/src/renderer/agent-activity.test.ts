import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentActivity, AgentPlanStep } from '@purlin/core';
import { ACTIVITY_LABELS, handoffToPrompt, heartbeatAgeLabel, visibleActivities, visiblePlan } from './agentActivity.js';

const root = path.resolve(import.meta.dirname, '../../../../');

function activity(id: string, kind: AgentActivity['kind'], createdAt: number, status: AgentActivity['status'] = 'open'): AgentActivity {
  return {
    id, workspaceId: 'ws', issueId: 'i1', agentId: 'codex', sessionId: 's1',
    kind, bodyMd: `Body ${id}`, status, createdAt, resolvedAt: null,
  };
}

function step(index: number, status: AgentPlanStep['status'] = 'pending'): AgentPlanStep {
  return {
    id: `p-${index}`, workspaceId: 'ws', issueId: 'i1', agentId: 'codex',
    stepIndex: index, text: `Step ${index}`, status, updatedAt: index,
  };
}

describe('agent affordances', () => {
  it('renders heartbeat age in plain language', () => {
    expect(heartbeatAgeLabel(1000, 1000)).toBe('just now');
    expect(heartbeatAgeLabel(1000, 61_000)).toBe('1m ago');
    expect(heartbeatAgeLabel(1000, 3_661_000)).toBe('1h ago');
    expect(heartbeatAgeLabel(Number.NaN)).toBe('unknown');
  });

  it('builds a copyable handoff from the four existing fields', () => {
    const prompt = handoffToPrompt({ identifier: 'PUR-1', title: 'Fix retry', tried: 'backoff', next: 'add jitter' });
    expect(prompt).toContain('PUR-1 Fix retry');
    expect(prompt).toContain('Tried: backoff');
    expect(prompt).toContain('Next: add jitter');
    expect(prompt).not.toContain('Failed:');
    expect(handoffToPrompt({})).toBe('');
    expect(handoffToPrompt({ next: 'x'.repeat(5000) }).length).toBeLessThan(2200);
  });
});

describe('agent activity panel helpers', () => {
  it('gives every typed kind a distinct human label', () => {
    const labels = Object.values(ACTIVITY_LABELS);
    expect(new Set(labels).size).toBe(6);
    expect(ACTIVITY_LABELS.elicitation).toMatch(/answer|decision/i);
    expect(ACTIVITY_LABELS.thought).not.toBe(ACTIVITY_LABELS.response);
  });

  it('caps the feed at 50 newest rows', () => {
    const rows = Array.from({ length: 70 }, (_, index) => activity(`a${index}`, 'thought', index));
    const shown = visibleActivities(rows);
    expect(shown).toHaveLength(50);
    expect(shown[0]!.createdAt).toBeGreaterThan(shown.at(-1)!.createdAt);
  });

  it('caps the plan at 12 ordered steps', () => {
    const steps = Array.from({ length: 20 }, (_, index) => step(index));
    const shown = visiblePlan(steps);
    expect(shown).toHaveLength(12);
    expect(shown.map((entry) => entry.stepIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe('agent activity panel wiring', () => {
  it('fetches with the preload API and offers a decision-queue deep link', () => {
    const app = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
    expect(app).toContain('window.purlin.agentActivity?.(issue.id)');
    expect(app).toContain('window.purlin.agentPlan?.(issue.id)');
    expect(app).toContain('data-purlin-id="agent-activity-panel"');
    expect(app).toContain('data-purlin-id={`elicitation-queue-');
    expect(app).toContain('onQueue()');
    expect(app).not.toMatch(/className=["'][^"']*(spinner|skeleton|loading)[^"']*["']/i);
  });

  it('exposes the fetch methods on the preload API and main IPC handlers', () => {
    const bridge = fs.readFileSync(path.join(root, 'apps/desktop/src/preload/bridge.ts'), 'utf8');
    const main = fs.readFileSync(path.join(root, 'apps/desktop/src/main/index.ts'), 'utf8');
    expect(bridge).toContain('agentActivity:');
    expect(bridge).toContain('agentPlan:');
    expect(bridge).toContain("'agent:activity'");
    expect(bridge).toContain("'agent:plan'");
    expect(main).toContain("handle('agent:activity'");
    expect(main).toContain("handle('agent:plan'");
  });
});
