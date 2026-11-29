# End-to-end encrypted chat

**Status:** alpha. In-app **Chat** view, 1:1 direct messages and broadcast.
The hub is a ciphertext-only relay.

## How it works

- Each device generates an **X25519** identity key. The private key is encrypted
  with async `safeStorage` and never leaves the device; the public key is
  published to the hub's `/v1/keys` directory.
- **Direct message:** the sender generates a fresh ephemeral X25519 keypair,
  derives an AES-256-GCM key with HKDF-SHA256, and sends only the ephemeral
  public key, nonce, ciphertext and tag. Each message has its own key.
- **Broadcast:** the sender encrypts once with a random room key, then wraps
  that room key separately to each **verified** device using the same direct
  scheme. Non-recipients have no wrapped key and cannot decrypt.
- Message context (kind, ephemeral key, recipient key, wrapped-key recipient id)
  is bound into HKDF, so changing the context or tampering with ciphertext
  fails authentication.
- A device fingerprint is the first 16 hex chars of SHA-256 over the public
  key, shown in four groups. **Verify it out of band** before messaging;
  verification is stored only on the verifying device.

## Guarantees

- The hub stores only ciphertext and public keys. It cannot read messages.
- The hub does not receive private keys, room keys or decryption material.
- A device not in the recipient set cannot decrypt a broadcast.
- Tampered ciphertext and changed contexts are rejected by AES-GCM auth.

## Limits — read these before relying on it

- This is **not** the Signal protocol. There is no double ratchet, no
  post-compromise secrecy, no group membership revocation cryptography, and no
  cryptographic sender authentication on direct messages — the sender is taken
  from the hub-authenticated device id plus your out-of-band fingerprint check.
- Revoking a hub device stops new delivery but does not erase ciphertext the
  device already pulled.
- Messages are cached in workspace settings, bounded to the last 200. They are
  local plaintext once decrypted.
- Broadcast keys are wrapped to verified devices at send time. A device
  verified later cannot read earlier broadcasts.
- Requires the optional hub. There is no peer-to-peer or LAN discovery.
- The audio/recording path uses the same local-OS-user trust boundary as the
  workspace folder.

## Verification

- `apps/desktop/src/main/chatCrypto.test.ts` — round trips, wrong-key failure,
  tamper and context rejection, fresh ephemeral keys, broadcast exclusion.
- `apps/hub/src/chat-store.test.ts` — ciphertext-only storage and delivery.
- `apps/hub/src/chat-e2e.test.ts` — two devices pair, publish keys, send direct
  and broadcast messages over the **real hub HTTP server**, then decrypt. The
  relay payload is asserted not to contain plaintext.
