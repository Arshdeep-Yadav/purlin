#!/usr/bin/env node
import path from 'node:path';
import fs from 'node:fs';
import { PurlinDb } from '@purlin/db';
import { createToken, SCOPES, type Scope } from './auth.js';
import { permissionLines } from './tool-catalog.js';
import { createHttpServer } from './http.js';
import { serveStdioWorkspace } from './stdio.js';

const [command = 'stdio', ...rest] = process.argv.slice(2);
const flag = (name: string, fallback?: string): string | undefined => {
  const index = rest.indexOf(`--${name}`);
  return index >= 0 ? rest[index + 1] : fallback;
};

const workspace = path.resolve(flag('workspace') ?? process.env.PURLIN_WORKSPACE ?? './purlin-workspace');

if (command === 'permissions') {
  for (const line of permissionLines()) console.log(line);
  process.exit(0);
}

if (!fs.existsSync(path.join(workspace, 'purlin.db'))) {
  console.error(`No workspace at ${workspace}`);
  process.exit(2);
}

const db = new PurlinDb(path.join(workspace, 'purlin.db'));

if (command === 'token') {
  const name = flag('name', 'agent') ?? 'agent';
  const scopes = (flag('scopes', 'read,write:issues,write:docs') ?? '').split(',').filter(Boolean) as Scope[];
  const unknown = scopes.filter((scope) => !(SCOPES as readonly string[]).includes(scope));
  if (unknown.length) {
    console.error(`Unknown scope: ${unknown.join(', ')}. Expected one of ${SCOPES.join(', ')}`);
    process.exit(2);
  }
  const token = createToken(db, name, scopes);
  console.log(token);
  db.close();
} else if (command === 'http') {
  const port = Number(flag('port', '7421'));
  createHttpServer(db, port);
  console.error(`Purlin MCP listening on 127.0.0.1:${port}/mcp`);
} else if (command === 'stdio') {
  serveStdioWorkspace(workspace);
} else {
  console.error(`Unknown command: ${command}`);
  db.close();
  process.exit(2);
}
