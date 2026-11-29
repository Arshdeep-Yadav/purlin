import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HubStore } from './store.js';

function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-chat-hub-'));
  return { dir, hub: new HubStore(dir) };
}

describe('hub chat relay', () => {
  it('stores only opaque ciphertext and delivers by recipient or broadcast', () => {
    const { dir, hub } = store();
    const code = hub.issueCode();
    const alice = hub.pair(code, 'alice', 'ALICE-PUBLIC-KEY', '')!;
    const bob = hub.pair(hub.issueCode(), 'bob', 'BOB-PUBLIC-KEY', '')!;

    hub.publishKey(alice.deviceId, 'ALICE-PUBLIC-KEY');
    hub.publishKey(bob.deviceId, 'BOB-PUBLIC-KEY');
    expect(hub.listKeys()).toEqual(expect.arrayContaining([
      { id: alice.deviceId, name: 'alice', publicKey: 'ALICE-PUBLIC-KEY' },
      { id: bob.deviceId, name: 'bob', publicKey: 'BOB-PUBLIC-KEY' },
    ]));

    hub.postChat(alice.deviceId, bob.deviceId, 'opaque-direct');
    hub.postChat(alice.deviceId, 'broadcast', 'opaque-broadcast');

    expect(hub.pullChat(bob.deviceId, 0).map((row) => row.payload)).toEqual(['opaque-direct', 'opaque-broadcast']);
    expect(hub.pullChat(alice.deviceId, 0).map((row) => row.payload)).toEqual(['opaque-broadcast']);
    expect(JSON.stringify(hub.pullChat(bob.deviceId, 0))).not.toContain('plaintext');
    hub.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
