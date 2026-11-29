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
export declare function generateIdentityKey(): IdentityKey;
/** Short fingerprint for out-of-band comparison. Never derived from private material. */
export declare function fingerprint(spkiBase64: string): string;
/** ECIES-style direct message: fresh ephemeral key gives per-message forward secrecy. */
export declare function encryptDirect(plaintext: string, recipientPublic: string, context?: string, senderPublic?: string): Envelope;
/** Direct messages are ciphertext-confidential; identity comes from the verified hub device id. */
export declare function decryptDirect(envelope: Envelope, recipientPrivate: string, _senderPublic?: string, context?: string): string;
/**
 * Broadcast: one room key encrypts the message, wrapped separately to each
 * recipient. The hub sees only ciphertext and key envelopes.
 */
export declare function encryptBroadcast(plaintext: string, recipients: Record<string, string>, senderPrivate: string, context?: string): BroadcastEnvelope;
export declare function decryptBroadcast(payload: BroadcastEnvelope, recipientPrivate: string, recipientId: string, senderPublic: string, context?: string): string;
