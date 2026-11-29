import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, } from 'node:crypto';
const b64 = (value) => Buffer.from(value).toString('base64');
const unb64 = (value) => Buffer.from(value, 'base64');
function publicKeyObject(spkiBase64) {
    return createPublicKey({ key: unb64(spkiBase64), format: 'der', type: 'spki' });
}
function privateKeyObject(pem) {
    return createPrivateKey(pem);
}
export function generateIdentityKey() {
    const { publicKey, privateKey } = generateKeyPairSync('x25519');
    return {
        publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
        privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    };
}
/** Short fingerprint for out-of-band comparison. Never derived from private material. */
export function fingerprint(spkiBase64) {
    const hex = createHash('sha256').update(unb64(spkiBase64)).digest('hex').slice(0, 16).toUpperCase();
    return hex.match(/.{4}/g).join(' ');
}
function derive(shared, ephemeralPublic, recipientPublic, context, senderPublic = '') {
    const info = Buffer.from(`purlin-chat:v1:${context}:${ephemeralPublic}:${recipientPublic}:${senderPublic}`, 'utf8');
    return Buffer.from(hkdfSync('sha256', shared, Buffer.alloc(0), info, 32));
}
function recipientPublicFrom(privateKey) {
    return createPublicKey(privateKeyObject(privateKey)).export({ format: 'der', type: 'spki' }).toString('base64');
}
function seal(plaintext, key) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return { nonce: b64(nonce), ct: b64(ct), tag: b64(cipher.getAuthTag()) };
}
function open(envelope, key) {
    const decipher = createDecipheriv('aes-256-gcm', key, unb64(envelope.nonce));
    decipher.setAuthTag(unb64(envelope.tag));
    return Buffer.concat([decipher.update(unb64(envelope.ct)), decipher.final()]);
}
/** ECIES-style direct message: fresh ephemeral key gives per-message forward secrecy. */
export function encryptDirect(plaintext, recipientPublic, context = 'chat:direct', senderPublic = '') {
    const ephemeral = generateKeyPairSync('x25519');
    const ephSpki = ephemeral.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    const shared = diffieHellman({
        privateKey: ephemeral.privateKey,
        publicKey: publicKeyObject(recipientPublic),
    });
    const key = derive(shared, ephSpki, recipientPublic, context, senderPublic);
    return { v: 1, eph: ephSpki, ...seal(Buffer.from(plaintext, 'utf8'), key) };
}
function openDirect(envelope, recipientPrivate, senderPublic, context) {
    if (envelope.v !== 1)
        throw new Error('Unsupported chat message version');
    const shared = diffieHellman({
        privateKey: privateKeyObject(recipientPrivate),
        publicKey: publicKeyObject(envelope.eph),
    });
    const key = derive(shared, envelope.eph, recipientPublicFrom(recipientPrivate), context, senderPublic);
    return open(envelope, key).toString('utf8');
}
/** Direct messages are ciphertext-confidential; identity comes from the verified hub device id. */
export function decryptDirect(envelope, recipientPrivate, _senderPublic = '', context = 'chat:direct') {
    return openDirect(envelope, recipientPrivate, '', context);
}
/**
 * Broadcast: one room key encrypts the message, wrapped separately to each
 * recipient. The hub sees only ciphertext and key envelopes.
 */
export function encryptBroadcast(plaintext, recipients, senderPrivate, context = 'chat:broadcast') {
    const roomKey = randomBytes(32);
    const sealed = seal(Buffer.from(plaintext, 'utf8'), roomKey);
    const senderPublic = recipientPublicFrom(senderPrivate);
    const keys = {};
    for (const [id, publicKey] of Object.entries(recipients)) {
        keys[id] = encryptDirect(roomKey.toString('base64'), publicKey, `${context}:wrap:${id}`, senderPublic);
    }
    return { v: 1, ...sealed, keys };
}
export function decryptBroadcast(payload, recipientPrivate, recipientId, senderPublic, context = 'chat:broadcast') {
    if (payload.v !== 1)
        throw new Error('Unsupported chat message version');
    const wrapped = payload.keys[recipientId];
    if (!wrapped)
        throw new Error('No key wrapped for this device');
    const roomKeyBase64 = openDirect(wrapped, recipientPrivate, senderPublic, `${context}:wrap:${recipientId}`);
    return open(payload, Buffer.from(roomKeyBase64, 'base64')).toString('utf8');
}
