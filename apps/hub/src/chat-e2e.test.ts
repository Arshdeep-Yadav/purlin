import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { HubStore } from './store.js';
import { createHubServer } from './server.js';
import {
  decryptBroadcast, decryptDirect, encryptBroadcast, encryptDirect,
  generateIdentityKey,
} from '../../desktop/src/main/chatCrypto.js';

describe('encrypted chat over the real hub HTTP surface', () => {
  it('relays ciphertext that only the intended device can read', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-chat-e2e-'));
    const store = new HubStore(dir);
    const server = createHubServer(store);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const alice = generateIdentityKey();
    const bob = generateIdentityKey();
    const pair = async (name: string) => {
      const response = await fetch(`${base}/v1/pair`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: store.issueCode(), name }),
      });
      return response.json() as Promise<{ token: string; deviceId: string }>;
    };
    const a = await pair('alice');
    const b = await pair('bob');
    const auth = (token: string) => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });

    await fetch(`${base}/v1/keys`, { method: 'POST', headers: auth(a.token), body: JSON.stringify({ publicKey: alice.publicKey }) });
    await fetch(`${base}/v1/keys`, { method: 'POST', headers: auth(b.token), body: JSON.stringify({ publicKey: bob.publicKey }) });
    const directory = await (await fetch(`${base}/v1/keys`, { headers: auth(a.token) })).json() as {
      devices: Array<{ id: string; name: string; publicKey: string }>;
    };

    const direct = encryptDirect('private standup note', bob.publicKey);
    await fetch(`${base}/v1/chat/send`, {
      method: 'POST', headers: auth(a.token),
      body: JSON.stringify({ to: b.deviceId, payload: JSON.stringify({ kind: 'direct', cipher: direct, senderPublic: alice.publicKey }) }),
    });
    const delivered = await (await fetch(`${base}/v1/chat/pull`, { headers: auth(b.token) })).json() as {
      messages: Array<{ payload: string }>;
    };
    const envelope = JSON.parse(delivered.messages[0]!.payload) as { cipher: ReturnType<typeof encryptDirect> };
    expect(decryptDirect(envelope.cipher, bob.privateKey)).toBe('private standup note');
    expect(delivered.messages[0]!.payload).not.toContain('private standup note');

    const recipients = Object.fromEntries(directory.devices.map((device) => [device.id, device.publicKey]));
    const broadcast = encryptBroadcast('team announcement', recipients, alice.privateKey);
    await fetch(`${base}/v1/chat/send`, {
      method: 'POST', headers: auth(a.token),
      body: JSON.stringify({ to: 'broadcast', payload: JSON.stringify({ kind: 'broadcast', cipher: broadcast, senderPublic: alice.publicKey }) }),
    });
    const bobMessages = await (await fetch(`${base}/v1/chat/pull`, { headers: auth(b.token) })).json() as {
      messages: Array<{ payload: string }>;
    };
    const last = JSON.parse(bobMessages.messages.at(-1)!.payload) as { cipher: ReturnType<typeof encryptBroadcast> };
    expect(decryptBroadcast(last.cipher, bob.privateKey, b.deviceId, alice.publicKey)).toBe('team announcement');

    await new Promise<void>((resolve) => server.close(() => resolve()));
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
