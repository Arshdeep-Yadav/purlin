import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PurlinDb } from './db.js';

function seeded(count: number): PurlinDb {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-perf-'));
  const db = PurlinDb.createWorkspace(dir, 'Perf', { type: 'user', id: 'local' });
  for (let i = 0; i < count; i += 1) {
    db.dispatch({
      type: 'issue.create', commandId: `p${i}`, actor: { type: 'user', id: 'local' },
      input: { title: `Issue ${i} billing retry`, description: 'exponential backoff with jitter' },
    });
  }
  return db;
}

describe('latency budgets', () => {
  it('boots, queries and searches from local SQLite without loading screens', () => {
    const db = seeded(300);
    const bootStart = performance.now();
    const boot = db.bootstrap(100);
    const bootMs = performance.now() - bootStart;
    const queryStart = performance.now();
    const issues = db.listIssues();
    const queryMs = performance.now() - queryStart;
    const searchStart = performance.now();
    const hits = db.search('billing');
    const searchMs = performance.now() - searchStart;

    expect(boot?.issues).toHaveLength(100);
    expect(issues).toHaveLength(300);
    expect(hits.length).toBeGreaterThan(0);
    expect(bootMs).toBeLessThan(150);
    expect(queryMs).toBeLessThan(150);
    expect(searchMs).toBeLessThan(150);
    db.close();
  }, 30_000);

  it('scales boot, filtered queries and search to 2000 issues', () => {
    const db = seeded(2000);
    const bootStart = performance.now();
    const boot = db.bootstrap(100);
    const bootMs = performance.now() - bootStart;
    const queryStart = performance.now();
    const filtered = db.listIssues().filter((issue) => issue.stateId === boot?.workspace.states[0]?.id);
    const queryMs = performance.now() - queryStart;
    const searchStart = performance.now();
    const hits = db.search('billing');
    const searchMs = performance.now() - searchStart;
    expect(boot?.issues).toHaveLength(100);
    expect(filtered.length).toBeGreaterThan(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(bootMs).toBeLessThan(150);
    expect(queryMs).toBeLessThan(100);
    expect(searchMs).toBeLessThan(100);
    db.close();
  }, 60_000);

  it('uses covering indexes for the hot issue filters', () => {
    const db = seeded(300);
    expect(db.schemaHealth().records.some((record) => record.name === 'hot-filter-indexes')).toBe(true);
    const byState = db.explain('SELECT id FROM issues WHERE state_id = ? ORDER BY updated_at DESC').join(' ');
    expect(byState).toContain('idx_issues_state_updated');
    const byAssignee = db.explain('SELECT id FROM issues WHERE assignee_id = ? AND state_id = ?').join(' ');
    expect(byAssignee).toContain('idx_issues_assignee_state');
    db.close();
  }, 30_000);
});
