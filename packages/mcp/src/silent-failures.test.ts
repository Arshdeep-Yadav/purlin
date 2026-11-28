import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';

const human: Actor = { type: 'user', id: 'local' };
const cleanups: Array<() => void> = [];

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-silent-'));
  const db = PurlinDb.createWorkspace(dir, 'Silent', human);
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function connect(db: PurlinDb, actor: Actor) {
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-silent-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

describe('MCP silent failures', () => {
  it('reports an unknown conflict id as an error instead of success', async () => {
    const db = workspace();
    const client = await connect(db, human);
    const response = await client.callTool({
      name: 'resolve_conflict', arguments: { id: 'missing-conflict', resolution: 'local', confirm: true },
    });
    expect(response.isError).toBe(true);
    expect(JSON.stringify(response)).toContain('NOT_FOUND');
  });

  it('reports a malformed board scene as an error instead of an empty board', async () => {
    const db = workspace();
    const raw = new DatabaseSync(db.file);
    raw.prepare(`INSERT INTO whiteboards(id,workspace_id,title,scene_json,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?)`).run(
      'board-malformed', db.getMeta()!.id, 'Broken board', '{"elements":"not-an-array"}', 'local', Date.now(), Date.now(),
    );
    raw.close();
    const client = await connect(db, human);
    const response = await client.callTool({ name: 'read_board', arguments: { id: 'board-malformed' } });
    expect(response.isError).toBe(true);
    expect(JSON.stringify(response)).toContain('MALFORMED_SCENE');
  });
});
