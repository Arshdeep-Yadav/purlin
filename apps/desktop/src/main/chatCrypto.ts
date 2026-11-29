import {
  createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey,
  diffieHellman, generateKeyPairSync, hkdfSync, randomBytes,
} from 'node:crypto';
import type { KeyObject } from 'node:crypto';

export type IdentityKey = {
  /** SPKI DER, base64 — safe to publish to the hub. */
  publicKey: string;
  /** PKCS#8 PEM, private — stored encrypted in the local workspace only. */
  privateKey: string;
};

export type Envelope = {
  v: 1;
  eph: string;
  nonce: string;
  ct: string;
  tag: string;
};

export type BroadcastEnvelope = {
  v: 1;
  nonce: string;
  ct: string;
  tag: string;
  keys: Record<string, Envelope>;
};

const b64 = (value: Uint8Array) => Buffer.from(value).toString('base64');
const unb64 = (value: string) => Buffer.from(value, 'base64');

function publicKeyObject(spkiBase64: string): KeyObject {
  return createPublicKey({ key: unb64(spkiBase64), format: 'der', type: 'spki' });
}

function privateKeyObject(pem: string): KeyObject {
  return createPrivateKey(pem);
}

export function generateIdentityKey(): IdentityKey {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  return {
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
  };
}

/** Short fingerprint for out-of-band comparison. Never derived from private material. */
export function fingerprint(spkiBase64: string): string {
  const hex = createHash('sha256').update(unb64(spkiBase64)).digest('hex').slice(0, 16).toUpperCase();
  return hex.match(/.{4}/g)!.join(' ');
}

function derive(shared: Uint8Array, ephemeralPublic: string, recipientPublic: string, context: string, senderPublic = ''): Buffer {
  const info = Buffer.from(`purlin-chat:v1:${context}:${ephemeralPublic}:${recipientPublic}:${senderPublic}`, 'utf8');
  return Buffer.from(hkdfSync('sha256', shared, Buffer.alloc(0), info, 32));
}

function recipientPublicFrom(privateKey: string): string {
  return createPublicKey(privateKeyObject(privateKey)).export({ format: 'der', type: 'spki' }).toString('base64');
}

function seal(plaintext: Buffer, key: Buffer): { nonce: string; ct: string; tag: string } {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { nonce: b64(nonce), ct: b64(ct), tag: b64(cipher.getAuthTag()) };
}

function open(envelope: { nonce: string; ct: string; tag: string }, key: Buffer): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key, unb64(envelope.nonce));
  decipher.setAuthTag(unb64(envelope.tag));
  return Buffer.concat([decipher.update(unb64(envelope.ct)), decipher.final()]);
}

/** ECIES-style direct message: fresh ephemeral key gives per-message forward secrecy. */
export function encryptDirect(plaintext: string, recipientPublic: string, context = 'chat:direct', senderPublic = ''): Envelope {
  const ephemeral = generateKeyPairSync('x25519');
  const ephSpki = ephemeral.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const shared = diffieHellman({
    privateKey: ephemeral.privateKey,
    publicKey: publicKeyObject(recipientPublic),
  });
  const key = derive(shared, ephSpki, recipientPublic, context, senderPublic);
  return { v: 1, eph: ephSpki, ...seal(Buffer.from(plaintext, 'utf8'), key) };
}

function openDirect(envelope: Envelope, recipientPrivate: string, senderPublic: string, context: string): string {
  if (envelope.v !== 1) throw new Error('Unsupported chat message version');
  const shared = diffieHellman({
    privateKey: privateKeyObject(recipientPrivate),
    publicKey: publicKeyObject(envelope.eph),
  });
  const key = derive(shared, envelope.eph, recipientPublicFrom(recipientPrivate), context, senderPublic);
  return open(envelope, key).toString('utf8');
}

/** Direct messages are ciphertext-confidential; identity comes from the verified hub device id. */
export function decryptDirect(envelope: Envelope, recipientPrivate: string, _senderPublic = '', context = 'chat:direct'): string {
  return openDirect(envelope, recipientPrivate, '', context);
}

/**
 * Broadcast: one room key encrypts the message, wrapped separately to each
 * recipient. The hub sees only ciphertext and key envelopes.
 */
export function encryptBroadcast(
  plaintext: string,
  recipients: Record<string, string>,
  senderPrivate: string,
  context = 'chat:broadcast',
): BroadcastEnvelope {
  const roomKey = randomBytes(32);
  const sealed = seal(Buffer.from(plaintext, 'utf8'), roomKey);
  const senderPublic = recipientPublicFrom(senderPrivate);
  const keys: Record<string, Envelope> = {};
  for (const [id, publicKey] of Object.entries(recipients)) {
    keys[id] = encryptDirect(roomKey.toString('base64'), publicKey, `${context}:wrap:${id}`, senderPublic);
  }
  return { v: 1, ...sealed, keys };
}

export function decryptBroadcast(
  payload: BroadcastEnvelope,
  recipientPrivate: string,
  recipientId: string,
  senderPublic: string,
  context = 'chat:broadcast',
): string {
  if (payload.v !== 1) throw new Error('Unsupported chat message version');
  const wrapped = payload.keys[recipientId];
  if (!wrapped) throw new Error('No key wrapped for this device');
  const roomKeyBase64 = openDirect(wrapped, recipientPrivate, senderPublic, `${context}:wrap:${recipientId}`);
  return open(payload, Buffer.from(roomKeyBase64, 'base64')).toString('utf8');
}
