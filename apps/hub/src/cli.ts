#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { HubStore } from './store.js';
import { createHubServer, listenHub } from './server.js';

const [command = 'serve', ...rest] = process.argv.slice(2);
const flag = (name: string, fallback?: string): string | undefined => {
  const index = rest.indexOf(`--${name}`);
  return index >= 0 ? rest[index + 1] : fallback;
};

const directory = path.resolve(flag('dir') ?? process.env.PURLIN_HUB_DIR ?? './purlin-hub');
const store = new HubStore(directory);

if (command === 'code') {
  console.log(store.issueCode(flag('workspace') ?? 'purlin-hub'));
  store.close();
} else if (command === 'revoke') {
  const id = rest[0] ?? flag('id');
  if (!id) {
    console.error('Usage: purlin-hub revoke <device-id>');
    store.close();
    process.exit(2);
  }
  console.log(store.revokeDevice(id) ? `Revoked ${id}` : `Device not found or already revoked: ${id}`);
  store.close();
} else if (command === 'serve') {
  const certPath = flag('cert');
  const keyPath = flag('key');
  const tls = certPath && keyPath
    ? { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) }
    : undefined;
  const server = createHubServer(store, { tls });
  void listenHub(server, { port: Number(flag('port') ?? '7420'), bind: flag('bind') ?? '127.0.0.1' }).then((port) => {
    console.error(`Purlin hub on ${tls ? 'https' : 'http'}://127.0.0.1:${port}`);
    console.error(`Pairing code: ${store.issueCode('purlin-hub')}`);
  });
} else {
  console.error(`Unknown command: ${command}`);
  store.close();
  process.exit(2);
}
