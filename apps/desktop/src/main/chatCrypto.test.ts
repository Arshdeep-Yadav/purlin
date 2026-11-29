import { describe, expect, it } from 'vitest';
import {
  decryptBroadcast, decryptDirect, encryptBroadcast, encryptDirect,
  fingerprint, generateIdentityKey, type Envelope,
} from './chatCrypto.js';

describe('chat identity', () => {
  it('generates distinct keys with a stable 16-hex fingerprint', () => {
    const a = generateIdentityKey();
    const b = generateIdentityKey();
    expect(a.publicKey).not.toBe(b.publicKey);
    expect(fingerprint(a.publicKey)).toMatch(/^[0-9A-F]{4}( [0-9A-F]{4}){3}$/);
    expect(fingerprint(a.publicKey)).toBe(fingerprint(a.publicKey));
  });
});

describe('direct encryption', () => {
  it('round-trips a message and rejects a different recipient', () => {
    const alice = generateIdentityKey();
    const bob = generateIdentityKey();
    const eve = generateIdentityKey();
    const envelope = encryptDirect('hello team', bob.publicKey, 'chat:direct');
    expect(decryptDirect(envelope, bob.privateKey, alice.publicKey, 'chat:direct')).toBe('hello team');
    expect(() => decryptDirect(envelope, eve.privateKey, alice.publicKey, 'chat:direct')).toThrow();
  });

  it('rejects tampered ciphertext and a changed context', () => {
    const bob = generateIdentityKey();
    const envelope = encryptDirect('secret', bob.publicKey, 'chat:direct');
    expect(() => decryptDirect({ ...envelope, ct: 'AAAA' } as Envelope, bob.privateKey, '', 'chat:direct')).toThrow();
    expect(() => decryptDirect(envelope, bob.privateKey, '', 'other:context')).toThrow();
  });

  it('uses a fresh ephemeral key for each message', () => {
    const bob = generateIdentityKey();
    expect(encryptDirect('same', bob.publicKey, 'c').eph)
      .not.toBe(encryptDirect('same', bob.publicKey, 'c').eph);
  });
});

describe('broadcast encryption', () => {
  it('wraps one room key per recipient and excludes non-recipients', () => {
    const sender = generateIdentityKey();
    const alice = generateIdentityKey();
    const bob = generateIdentityKey();
    const eve = generateIdentityKey();
    const payload = encryptBroadcast('standup notes', {
      alice: alice.publicKey, bob: bob.publicKey,
    }, sender.privateKey, 'chat:broadcast');
    expect(decryptBroadcast(payload, alice.privateKey, 'alice', sender.publicKey, 'chat:broadcast')).toBe('standup notes');
    expect(decryptBroadcast(payload, bob.privateKey, 'bob', sender.publicKey, 'chat:broadcast')).toBe('standup notes');
    expect(() => decryptBroadcast(payload, eve.privateKey, 'eve', sender.publicKey, 'chat:broadcast')).toThrow();
  });
});
