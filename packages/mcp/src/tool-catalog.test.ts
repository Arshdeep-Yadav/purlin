import { afterEach, describe, expect, it } from 'vitest';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';
import { createToken } from './auth.js';
import { createHttpServer } from './http.js';
import { MCP_TOOLS, permissionLines, toolSpec } from './tool-catalog.js';

const cleanups: Array<() => void> = [];

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-catalog-'));
  const db = PurlinDb.createWorkspace(dir, 'Catalog', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function callHttp(port: number, mount: string, token: string, name: string) {
  return fetch(`http://127.0.0.1:${port}${mount}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'mcp-protocol-version': '2026-07-28',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }),
  });
}

describe('MCP tool catalog', () => {
  it('is the single source of truth for every registered tool', async () => {
    const db = workspace();
    const server = createServer(db, { type: 'agent', id: 'test-agent', sessionId: 's1' });
    const client = new Client({ name: 'purlin-catalog-test', version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const registered = (await client.listTools()).tools.map((tool) => tool.name).sort();
    const catalogued = MCP_TOOLS.map((tool) => tool.name).sort();
    expect(registered).toEqual(catalogued);
    expect(new Set(catalogued).size).toBe(catalogued.length);
  });

  it('prints every registered tool exactly once in the permissions surface', () => {
    const output = permissionLines().join('\n');
    for (const tool of MCP_TOOLS) {
      const matches = output.match(new RegExp(`\\b${tool.name}\\b`, 'g')) ?? [];
      expect(matches, tool.name).toHaveLength(1);
    }
  });

  it('keeps human-only decisions out of the write:issues agent surface', () => {
    const write = permissionLines().find((line) => line.startsWith('write:issues:')) ?? '';
    const human = permissionLines().find((line) => line.startsWith('human-only in UI:')) ?? '';
    for (const name of [
      'triage_issue', 'approve_change', 'answer_elicitation', 'revert_approval',
      'activate_cycle', 'decide_review', 'list_recipes', 'save_recipe',
    ]) {
      expect(write).not.toContain(name);
      expect(human).toContain(name);
      expect(toolSpec(name)?.humanOnly).toBe(true);
    }
  });

  it('denies a read token on every mutating tool on both mounts', async () => {
    const db = workspace();
    const readToken = createToken(db, 'reader', ['read']);
    const server = createHttpServer(db, 0);
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    try {
      for (const tool of MCP_TOOLS.filter((entry) => entry.scope !== 'read')) {
        for (const mount of ['/mcp', '/mcp/readonly']) {
          const response = await callHttp(port, mount, readToken, tool.name);
          expect(response.status, `${tool.name} on ${mount}`).toBe(403);
        }
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('denies a write token on the readonly mount for every mutating tool', async () => {
    const db = workspace();
    const writeToken = createToken(db, 'writer', ['read', 'write:issues', 'write:docs', 'write:boards']);
    const server = createHttpServer(db, 0);
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    try {
      for (const tool of MCP_TOOLS.filter((entry) => entry.scope !== 'read')) {
        const response = await callHttp(port, '/mcp/readonly', writeToken, tool.name);
        expect(response.status, tool.name).toBe(403);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
