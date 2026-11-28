import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HubStore } from './store.js';
import { createHubServer, listenHub } from './server.js';

const cleanups: Array<() => void> = [];
function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-hub-'));
  const instance = new HubStore(dir);
  cleanups.push(() => { instance.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return instance;
}

afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

describe('hub', () => {
  it('pairs once with a short-lived code and rejects reuse', () => {
    const s = store();
    const code = s.issueCode('ws-1');
    const first = s.pair(code, 'laptop');
    expect(first?.token).toMatch(/^purlin_hub_/);
    expect(s.pair(code, 'attacker')).toBeNull();
    expect(s.device(first!.token)?.name).toBe('laptop');
  });

  it('relays ops with monotonic hub sequence and audit', () => {
    const s = store();
    const code = s.issueCode('ws-1');
    const { token } = s.pair(code, 'a')!;
    const seq = s.push(s.device(token)!.id, [
      { op_id: 'o1', device_id: 'a', hlc: '1', entity_type: 'issue', entity_id: 'i1', kind: 'issue.create', payload_json: '{}', schema_ver: 1 },
      { op_id: 'o2', device_id: 'a', hlc: '2', entity_type: 'issue', entity_id: 'i1', kind: 'issue.update', payload_json: '{}', schema_ver: 1 },
    ]);
    expect(seq).toBe(2);
    expect(s.pull(0, 10)).toHaveLength(2);
    expect(s.pull(1, 10)).toHaveLength(1);
    expect(s.auditLog().some((row) => row.action === 'sync.push')).toBe(true);
  });

  it('serves pairing, push and pull over HTTP', async () => {
    const s = store();
    const code = s.issueCode('ws-1');
    const server = createHubServer(s);
    await listenHub(server, { port: 0 });
    const port = (server.address() as AddressInfo).port;
    const pairResponse = await fetch(`http://127.0.0.1:${port}/v1/pair`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, name: 'http-agent' }),
    });
    expect(pairResponse.status).toBe(200);
    const { token } = await pairResponse.json() as { token: string };
    const pushResponse = await fetch(`http://127.0.0.1:${port}/v1/sync/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ ops: [{ op_id: 'h1', device_id: 'd', hlc: '1', entity_type: 'issue', entity_id: 'i', kind: 'create', payload_json: '{}', schema_ver: 1 }] }),
    });
    expect(pushResponse.status).toBe(200);
    const pullResponse = await fetch(`http://127.0.0.1:${port}/v1/sync/pull?since=0`, { headers: { authorization: `Bearer ${token}` } });
    const body = await pullResponse.json() as { ops: unknown[] };
    expect(body.ops).toHaveLength(1);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('lists every device with revocation state but no token material', () => {
    const s = store();
    const a = s.pair(s.issueCode('ws'), 'laptop')!;
    const b = s.pair(s.issueCode('ws'), 'phone')!;
    s.revokeDevice(a.deviceId);

    const devices = s.listDevices();

    expect(devices).toHaveLength(2);
    expect(devices).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: a.deviceId, name: 'laptop', revokedAt: expect.any(Number) }),
      expect.objectContaining({ id: b.deviceId, name: 'phone', revokedAt: null }),
    ]));
    expect(devices.every((device) => !('token' in device) && !('token_hash' in device))).toBe(true);
  });

  it('revokes a device so its token can no longer pull, and audits the revoke', async () => {
    const s = store();
    const { token, deviceId } = s.pair(s.issueCode('ws'), 'revoked-device')!;
    expect(s.revokeDevice(deviceId)).toBe(true);
    expect(s.device(token)).toBeNull();
    expect(s.revokeDevice(deviceId)).toBe(false);

    const server = createHubServer(s);
    await listenHub(server, { port: 0 });
    const port = (server.address() as AddressInfo).port;
    const pull = await fetch(`http://127.0.0.1:${port}/v1/sync/pull?since=0`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(pull.status).toBe(401);
    const devices = await fetch(`http://127.0.0.1:${port}/v1/devices`, {
      headers: { authorization: `Bearer ${s.pair(s.issueCode('ws'), 'viewer')!.token}` },
    });
    expect(devices.status).toBe(200);
    const body = await devices.json() as { devices: Array<{ id: string; revokedAt: number | null }> };
    expect(body.devices.find((device) => device.id === deviceId)?.revokedAt).toEqual(expect.any(Number));
    expect(s.auditLog().some((event) => event.action === 'device.revoke' && event.target === deviceId)).toBe(true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
