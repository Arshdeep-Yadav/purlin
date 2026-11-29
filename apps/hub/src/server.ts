import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { HubStore, type HubOp } from './store.js';

interface HubServerOptions {
  port?: number;
  bind?: string;
  workspaceId?: string;
  tls?: { key: Buffer; cert: Buffer };
}

function json(res: http.ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

export function createHubServer(store: HubStore, options: HubServerOptions = {}): http.Server {
  const workspaceId = options.workspaceId ?? 'purlin-hub';
  const handler = (req: http.IncomingMessage, res: http.ServerResponse) => {
    void (async () => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
      if (url.pathname === '/v1/pair' && req.method === 'POST') {
        const body = await readJson(req);
        const paired = store.pair(String(body.code ?? ''), String(body.name ?? 'device'), String(body.publicKey ?? ''), String(body.spki ?? ''));
        if (!paired) {
          store.audit('anonymous', 'pair', null, 'deny');
          return json(res, 401, { error: 'invalid_or_expired_code' });
        }
        return json(res, 200, paired);
      }

      const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? '';
      const device = store.device(token);
      if (!device) {
        store.audit('anonymous', url.pathname, null, 'deny');
        return json(res, 401, { error: 'unauthorized' });
      }

      if (url.pathname === '/v1/sync/push' && req.method === 'POST') {
        const body = await readJson(req);
        const ops = Array.isArray(body.ops) ? body.ops as HubOp[] : [];
        const seq = store.push(device.id, ops);
        return json(res, 200, { hubSeq: seq });
      }
      if (url.pathname === '/v1/sync/pull' && req.method === 'GET') {
        const since = Number(url.searchParams.get('since') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? 500);
        return json(res, 200, { ops: store.pull(since, limit) });
      }
      if (url.pathname === '/v1/sync/snapshot' && req.method === 'GET') {
        return json(res, 200, { entities: store.snapshot() });
      }
      if (url.pathname === '/v1/workspace' && req.method === 'GET') {
        return json(res, 200, { id: workspaceId });
      }
      if (url.pathname === '/v1/presence' && req.method === 'GET') {
        return json(res, 200, { devices: [{ id: device.id, name: device.name, lastSeen: Date.now() }] });
      }
      if (url.pathname === '/v1/devices' && req.method === 'GET') {
        return json(res, 200, { devices: store.listDevices() });
      }
      if (url.pathname === '/v1/keys' && req.method === 'GET') {
        return json(res, 200, { devices: store.listKeys() });
      }
      if (url.pathname === '/v1/keys' && req.method === 'POST') {
        const body = await readJson(req);
        const key = String(body.publicKey ?? '');
        if (!key || key.length > 2048) return json(res, 400, { error: 'invalid_public_key' });
        return json(res, 200, { ok: store.publishKey(device.id, key) });
      }
      if (url.pathname === '/v1/chat/send' && req.method === 'POST') {
        const body = await readJson(req);
        const to = String(body.to ?? '');
        const payload = String(body.payload ?? '');
        if (!/^[a-f0-9]{24}$|^broadcast$/.test(to) || !payload || payload.length > 512_000) {
          return json(res, 400, { error: 'invalid_message' });
        }
        const id = store.postChat(device.id, to, payload);
        return json(res, 201, { id });
      }
      if (url.pathname === '/v1/chat/pull' && req.method === 'GET') {
        const since = Number(url.searchParams.get('since') ?? 0);
        return json(res, 200, { messages: store.pullChat(device.id, Number.isFinite(since) ? since : 0) });
      }
      if (url.pathname === '/v1/audit' && req.method === 'GET') {
        return json(res, 200, { events: store.auditLog() });
      }
      return json(res, 404, { error: 'not_found' });
    })().catch((error: unknown) => {
      store.audit('anonymous', 'error', null, 'error');
      json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    });
  };
  return options.tls ? https.createServer(options.tls, handler) : http.createServer(handler);
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function listenHub(server: http.Server, options: HubServerOptions = {}): Promise<number> {
  const port = options.port ?? 7420;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, options.bind ?? '127.0.0.1', resolve);
  });
  return (server.address() as AddressInfo).port;
}
