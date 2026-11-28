import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { LoopRecipe, RecipeSaveInput } from '@purlin/core';
import { serializeHlc } from '@purlin/core';
import { PurlinDb } from './db.js';

const dirs: string[] = [];
const dbs: PurlinDb[] = [];
const local = { type: 'user' as const, id: 'local' };
const agent = { type: 'agent' as const, id: 'codex', sessionId: 'ses_1' };

function workspace(name = 'Test'): PurlinDb {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-recipe-'));
  dirs.push(dir);
  const db = PurlinDb.createWorkspace(dir, name, local);
  dbs.push(db);
  return db;
}

const rules = [{ key: 'triage', kind: 'triage_reminder', intervalMs: 3_600_000 }] as RecipeSaveInput['rules'];

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try { db.close(); } catch { /* already closed */ }
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('loop recipe schema', () => {
  it('installs an idempotent, checksummed step 12 with the status index', () => {
    const db = workspace();
    const health = db.schemaHealth();
    const step = health.records.find((record) => record.version === 12);
    expect(step).toMatchObject({ name: 'loop-recipes' });
    expect(step?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(health.mismatches).toEqual([]);
    expect(health.userVersion).toBeGreaterThanOrEqual(12);

    const raw = new DatabaseSync(db.file);
    const indexes = raw.prepare("PRAGMA index_list('loop_recipes')").all() as Array<{ name: string }>;
    expect(indexes.map((row) => row.name)).toContain('idx_loop_recipes_status');
    raw.close();

    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    expect(reopened.schemaHealth().records.filter((record) => record.version === 12)).toHaveLength(1);
    expect(reopened.schemaHealth().mismatches).toEqual([]);
  });
});

describe('saving versions', () => {
  it('creates immutable draft versions and emits one outbox op per save', () => {
    const db = workspace();
    const first: LoopRecipe = db.saveRecipe({ name: 'Daily', rules }, 'local');
    expect(first).toMatchObject({ name: 'Daily', version: 1, authorId: 'local', status: 'draft' });
    expect(JSON.parse(first.rulesJson)).toEqual(rules);

    const second = db.dispatch({
      type: 'recipe.save', commandId: 'r2', actor: local,
      input: { name: 'Daily', rules: [{ key: 'cycle', kind: 'cycle_digest', intervalMs: 604_800_000 }] },
    });
    expect(second.ok).toBe(true);
    expect(db.listRecipes().filter((row) => row.name === 'Daily').map((row) => row.version)).toEqual([2, 1]);
    expect(db.activeRecipe()).toBeNull();
    expect(db.pendingOps().filter((op) => op.entity_type === 'loop_recipe' && op.kind === 'recipe.save')).toHaveLength(2);
  });

  it('rejects invalid saves before any write or outbox op', () => {
    const db = workspace();
    const base: RecipeSaveInput = { name: 'Daily', rules };
    const longRules = Array.from({ length: 8 }, (_, index) => ({
      key: `${'k'.repeat(480)}${index}`, kind: 'triage_reminder' as const, intervalMs: 3_600_000,
    }));
    const invalid: RecipeSaveInput[] = [
      { ...base, name: '' },
      { ...base, name: 'x'.repeat(81) },
      { ...base, rules: [] },
      { ...base, rules: Array.from({ length: 9 }, (_, index) => ({ key: `k${index}`, kind: 'triage_reminder' as const, intervalMs: 3_600_000 })) },
      { ...base, rules: [rules[0]!, rules[0]!] },
      { ...base, rules: [{ key: 'k', kind: 'chat' as never, intervalMs: 3_600_000 }] },
      { ...base, rules: [{ key: 'k', kind: 'triage_reminder', intervalMs: 3_599_999 }] },
      { ...base, rules: [{ key: 'k', kind: 'triage_reminder', intervalMs: 604_800_001 }] },
      { ...base, rules: longRules },
    ];
    for (const input of invalid) {
      const result = db.dispatch({ type: 'recipe.save', commandId: 'bad', actor: local, input });
      expect(result.ok).toBe(false);
    }
    expect(db.listRecipes()).toHaveLength(0);
    expect(db.pendingOps().some((op) => op.entity_type === 'loop_recipe')).toBe(false);
  });

  it('requires a human actor for saving and activating', () => {
    const db = workspace();
    const deniedSave = db.dispatch({
      type: 'recipe.save', commandId: 'bad-actor', actor: agent, input: { name: 'Daily', rules },
    });
    expect(deniedSave.ok).toBe(false);
    if (!deniedSave.ok) expect(deniedSave.error.code).toBe('HUMAN_REQUIRED');

    const recipe = db.saveRecipe({ name: 'Daily', rules }, 'local');
    const deniedActivate = db.dispatch({
      type: 'recipe.activate', commandId: 'bad-actor-2', actor: agent, input: { id: recipe.id },
    });
    expect(deniedActivate.ok).toBe(false);
    if (!deniedActivate.ok) expect(deniedActivate.error.code).toBe('HUMAN_REQUIRED');
    expect(db.activeRecipe()).toBeNull();
  });
});

describe('activation', () => {
  it('keeps only one active recipe and records the activation', () => {
    const db = workspace();
    const first = db.saveRecipe({ name: 'A', rules }, 'local');
    const second = db.saveRecipe({ name: 'B', rules }, 'local');
    const activated = db.dispatch({
      type: 'recipe.activate', commandId: 'act', actor: local, input: { id: first.id },
    });
    expect(activated.ok).toBe(true);
    expect(db.activeRecipe()).toMatchObject({ id: first.id, name: 'A', status: 'active' });
    expect(db.listRecipes().find((row) => row.id === second.id)?.status).toBe('draft');
    expect(db.pendingOps().some((op) => op.entity_type === 'loop_recipe' && op.kind === 'recipe.activate')).toBe(true);

    const missing = db.dispatch({
      type: 'recipe.activate', commandId: 'missing', actor: local, input: { id: 'missing' },
    });
    expect(missing.ok).toBe(false);

    expect(db.activateRecipe(second.id)).toMatchObject({ id: second.id, status: 'active' });
    expect(db.activeRecipe()?.id).toBe(second.id);
    expect(db.listRecipes().find((row) => row.id === first.id)?.status).toBe('draft');
  });
});

describe('remote recipe ops', () => {
  it('converges saved versions and activation, ignoring stale replays', () => {
    const a = workspace('A');
    const b = workspace('B');
    const recipe = a.saveRecipe({ name: 'Daily', rules }, 'local');
    for (const op of a.pendingOps()) b.applyRemoteOp({ ...op, hub_seq: 1 });
    expect(b.listRecipes()[0]).toMatchObject({ id: recipe.id, name: 'Daily', version: 1, status: 'draft' });

    const activated = a.dispatch({
      type: 'recipe.activate', commandId: 'act-remote', actor: local, input: { id: recipe.id },
    });
    expect(activated.ok).toBe(true);
    const activationOp = a.pendingOps().find((op) => op.kind === 'recipe.activate')!;
    b.applyRemoteOp({ ...activationOp, hub_seq: 2 });
    expect(b.activeRecipe()).toMatchObject({ id: recipe.id, status: 'active' });

    const stale = serializeHlc({ wallMs: 1, counter: 0, deviceId: 'ancient' });
    b.applyRemoteOp({
      op_id: 'stale-recipe', hlc: stale, entity_type: 'loop_recipe', entity_id: recipe.id,
      kind: 'recipe.save', schema_ver: 1, hub_seq: 3,
      payload_json: JSON.stringify({ ...recipe, name: 'Ancient' }),
    });
    expect(b.listRecipes().map((row) => row.name)).toEqual(['Daily']);
    expect(b.activeRecipe()?.id).toBe(recipe.id);
  });
});
