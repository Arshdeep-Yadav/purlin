import { McpServer } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import type { PurlinDb } from '@purlin/db';
import { registerTools } from './tools.js';

export function createServer(db: PurlinDb, actor: Actor): McpServer {
  const server = new McpServer(
    { name: 'purlin', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  registerTools(server, db, actor);
  return server;
}
