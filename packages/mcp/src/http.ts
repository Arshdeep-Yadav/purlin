import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { PurlinDb } from '@purlin/db';
import { authorize, type Scope } from './auth.js';
import { createServer } from './server.js';
import { toolSpec } from './tool-catalog.js';

function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

export function createHttpServer(db: PurlinDb, port = 7421) {
  return http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
      if (!allowedOrigin(req.headers.origin)) {
        res.writeHead(403).end('Origin not allowed');
        return;
      }
      if (url.pathname !== '/mcp' && url.pathname !== '/mcp/readonly') {
        res.writeHead(404).end('Not found');
        return;
      }
      const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? '';
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const rawBody = Buffer.concat(chunks);
      let required: Scope = 'read';
      try {
        const message = JSON.parse(rawBody.toString('utf8')) as { method?: string; params?: { name?: string } };
        if (message.method === 'tools/call') {
          const spec = toolSpec(String(message.params?.name ?? ''));
          if (spec?.humanOnly) {
            // Human decisions are made in the UI; no bearer token is an actor.type='user'.
            res.writeHead(403).end('Human-only tool; use the UI');
            return;
          }
          required = spec?.scope ?? 'read';
        }
      } catch { /* not a JSON-RPC call; policy layer will validate */ }
      if (url.pathname === '/mcp/readonly' && required !== 'read') {
        res.writeHead(403).end('Read-only endpoint');
        return;
      }
      const auth = authorize(db, bearer, required);
      if (!auth.ok) {
        // A valid token lacking the tool's scope is forbidden, not unauthenticated.
        if (auth.code === 'insufficient_scope') res.writeHead(403).end(auth.reason);
        else res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end(auth.reason);
        return;
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      headers.set('mcp-protocol-version', String(req.headers['mcp-protocol-version'] ?? '2026-07-28'));
      const request = new Request(url, {
        method: req.method ?? 'POST',
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : rawBody,
      });
      const handler = createMcpHandler(() => createServer(db, auth.actor));
      const response = await handler.fetch(request);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch((error: unknown) => {
      res.writeHead(500).end(error instanceof Error ? error.message : String(error));
    });
  }).listen(port, '127.0.0.1');
}
