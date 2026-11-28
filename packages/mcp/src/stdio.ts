import path from 'node:path';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';

export function serveStdioWorkspace(workspaceDir: string) {
  const db = new PurlinDb(path.join(workspaceDir, 'purlin.db'));
  // stdio is a trusted local transport (no bearer token): the operator's env
  // sets the display identity. This is NOT honoured on HTTP, where actor id and
  // session are bound to the immutable token id by authorize(). Every tool that
  // touches claims or presence also rejects caller-supplied agentId/sessionId.
  const actor = {
    type: 'agent' as const,
    id: process.env.PURLIN_AGENT_ID ?? 'mcp-stdio',
    sessionId: process.env.PURLIN_AGENT_SESSION ?? 'stdio',
  };
  return serveStdio(() => createServer(db, actor));
}
