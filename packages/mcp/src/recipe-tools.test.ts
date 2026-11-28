import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';
import { permissionLines } from './tool-catalog.js';

const cleanups: Array<() => void> = [];

async function connected(actor: Actor = { type: 'user', id: 'local' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-recipe-tools-'));
  const db = PurlinDb.createWorkspace(dir, 'MCP', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, db };
}

const rules = [{ key: 'triage', kind: 'triage_reminder', intervalMs: 3_600_000 }];

function text(result: unknown): string {
  return JSON.stringify(result);
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('recipe MCP tools', () => {
  it('exposes both tools, saves a version and lists recipes', async () => {
    const { client, db } = await connected();
    const tools = await client.listTools();
    const names = tools.tools.map((tool) => tool.name);
    expect(names).toContain('list_recipes');
    expect(names).toContain('save_recipe');

    const saved = await client.callTool({ name: 'save_recipe', arguments: { name: 'Daily', rules } });
    expect(saved.isError).not.toBe(true);
    expect(text(saved)).toContain('"version":1');
    expect(db.listRecipes()).toHaveLength(1);

    const listed = await client.callTool({ name: 'list_recipes', arguments: {} });
    expect(listed.isError).not.toBe(true);
    expect(text(listed)).toContain('Daily');

    const second = await client.callTool({ name: 'save_recipe', arguments: { name: 'Daily', rules } });
    expect(second.isError).not.toBe(true);
    expect(text(second)).toContain('"version":2');
  });

  it('denies both tools to an agent actor', async () => {
    const { client } = await connected({ type: 'agent', id: 'codex', sessionId: 's1' });
    for (const [name, args] of [
      ['list_recipes', {}],
      ['save_recipe', { name: 'Daily', rules }],
    ] as const) {
      const denied = await client.callTool({ name, arguments: args });
      expect(denied.isError).toBe(true);
      expect(text(denied)).toContain('HUMAN_REQUIRED');
    }
  });

  it('documents both tools as human-only in the CLI permission surface', () => {
    const humanOnly = permissionLines().find((line) => line.includes('human-only in UI')) ?? '';
    expect(humanOnly).toContain('list_recipes');
    expect(humanOnly).toContain('save_recipe');
  });
});
