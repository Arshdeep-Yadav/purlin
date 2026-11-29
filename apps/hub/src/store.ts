import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';

export interface HubDevice {
  id: string;
  name: string;
  revokedAt: number | null;
}

export interface HubOp {
  op_id: string;
  device_id: string;
  hlc: string;
  entity_type: string;
  entity_id: string;
  kind: string;
  payload_json: string;
  schema_ver: number;
  hub_seq?: number;
}

export class HubStore {
  private readonly db: Database.Database;

  constructor(directory: string) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.db = new Database(path.join(directory, 'hub.db'));
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS pair_codes (
        code_hash TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
        public_key TEXT NOT NULL DEFAULT '', spki TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL, revoked_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS ops (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, op_id TEXT NOT NULL UNIQUE,
        device_id TEXT NOT NULL, hlc TEXT NOT NULL, entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL, kind TEXT NOT NULL, payload_json TEXT NOT NULL,
        schema_ver INTEGER NOT NULL, hub_seq INTEGER, created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ops_hub ON ops(hub_seq);
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, from_id TEXT NOT NULL,
        to_id TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_to ON chat_messages(to_id, id);
      CREATE TABLE IF NOT EXISTS audit (
        id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
        target TEXT, result TEXT NOT NULL, at INTEGER NOT NULL
      );
    `);
  }

  static hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  issueCode(workspaceId = 'purlin-hub', ttlMs = 120_000): string {
    const code = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0');
    this.db.prepare('INSERT INTO pair_codes(code_hash,workspace_id,expires_at,created_at) VALUES (?,?,?,?)')
      .run(HubStore.hash(code), workspaceId, Date.now() + ttlMs, Date.now());
    return code;
  }

  pair(code: string, name: string, publicKey = '', spki = ''): { token: string; deviceId: string } | null {
    const row = this.db.prepare('SELECT code_hash,workspace_id,expires_at,used_at FROM pair_codes WHERE code_hash = ?').get(HubStore.hash(code)) as { code_hash: string; workspace_id: string; expires_at: number; used_at: number | null } | undefined;
    if (!row || row.used_at || row.expires_at < Date.now()) return null;
    const token = `purlin_hub_${randomBytes(32).toString('base64url')}`;
    const deviceId = randomBytes(12).toString('hex');
    this.db.transaction(() => {
      this.db.prepare('UPDATE pair_codes SET used_at = ? WHERE code_hash = ?').run(Date.now(), row.code_hash);
      this.db.prepare('INSERT INTO devices(id,name,token_hash,public_key,spki,created_at) VALUES (?,?,?,?,?,?)')
        .run(deviceId, name, HubStore.hash(token), publicKey, spki, Date.now());
      this.audit(deviceId, 'pair', name, 'allow');
    })();
    return { token, deviceId };
  }

  device(token: string): { id: string; name: string } | null {
    const row = this.db.prepare('SELECT id,name,revoked_at FROM devices WHERE token_hash = ?').get(HubStore.hash(token)) as { id: string; name: string; revoked_at: number | null } | undefined;
    return row && !row.revoked_at ? { id: row.id, name: row.name } : null;
  }

  /** Display-only device inventory: no token material and no authority data. */
  listDevices(): HubDevice[] {
    const rows = this.db.prepare('SELECT id,name,revoked_at FROM devices ORDER BY created_at,id')
      .all() as Array<{ id: string; name: string; revoked_at: number | null }>;
    return rows.map((row) => ({ id: row.id, name: row.name, revokedAt: row.revoked_at }));
  }

  /** Publish a device's X25519 public key. The hub never sees private material. */
  publishKey(deviceId: string, publicKey: string): boolean {
    return this.db.prepare('UPDATE devices SET public_key = ? WHERE id = ? AND revoked_at IS NULL').run(publicKey, deviceId).changes > 0;
  }

  /** Directory of device ids, display names and public keys for key exchange. */
  listKeys(): Array<{ id: string; name: string; publicKey: string }> {
    const rows = this.db.prepare('SELECT id,name,public_key FROM devices WHERE revoked_at IS NULL ORDER BY created_at,id')
      .all() as Array<{ id: string; name: string; public_key: string }>;
    return rows.map((row) => ({ id: row.id, name: row.name, publicKey: row.public_key }));
  }

  /** Relay opaque ciphertext. `toId === 'broadcast'` delivers to every active device. */
  postChat(fromId: string, toId: string, payload: string): number {
    return this.db.prepare('INSERT INTO chat_messages(from_id,to_id,payload,created_at) VALUES (?,?,?,?)')
      .run(fromId, toId, payload, Date.now()).lastInsertRowid as number;
  }

  pullChat(deviceId: string, since = 0, limit = 200): Array<{ id: number; from: string; to: string; payload: string; at: number }> {
    const rows = this.db.prepare(`SELECT id,from_id,to_id,payload,created_at FROM chat_messages
      WHERE id > ? AND (to_id = ? OR to_id = 'broadcast')
      ORDER BY id LIMIT ?`).all(since, deviceId, Math.min(limit, 500)) as Array<{
        id: number; from_id: string; to_id: string; payload: string; created_at: number;
      }>;
    return rows.map((row) => ({ id: row.id, from: row.from_id, to: row.to_id, payload: row.payload, at: row.created_at }));
  }

  revokeDevice(id: string): boolean {
    return this.db.transaction(() => {
      const result = this.db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
        .run(Date.now(), id);
      if (result.changes > 0) this.audit('cli', 'device.revoke', id, 'allow');
      return result.changes > 0;
    })();
  }

  push(deviceId: string, ops: HubOp[]): number {
    return this.db.transaction(() => {
      const insert = this.db.prepare(`INSERT OR IGNORE INTO ops(op_id,device_id,hlc,entity_type,entity_id,kind,payload_json,schema_ver,hub_seq,created_at)
        VALUES (@op_id,@device_id,@hlc,@entity_type,@entity_id,@kind,@payload_json,@schema_ver,@hub_seq,@created_at)`);
      let last = (this.db.prepare('SELECT MAX(hub_seq) AS n FROM ops').get() as { n: number | null }).n ?? 0;
      for (const op of ops) {
        last += 1;
        insert.run({ ...op, hub_seq: last, created_at: Date.now() });
      }
      this.audit(deviceId, 'sync.push', `${ops.length} ops`, 'allow');
      return last;
    })();
  }

  pull(since: number, limit: number): Array<HubOp & { hub_seq: number }> {
    return this.db.prepare('SELECT op_id,device_id,hlc,entity_type,entity_id,kind,payload_json,schema_ver,hub_seq FROM ops WHERE hub_seq > ? ORDER BY hub_seq LIMIT ?')
      .all(since, Math.min(limit, 1000)) as Array<HubOp & { hub_seq: number }>;
  }

  snapshot(): Array<Record<string, unknown>> {
    const rows = this.db.prepare('SELECT entity_type,entity_id,kind,payload_json,MAX(hub_seq) AS seq FROM ops GROUP BY entity_type,entity_id').all() as Array<{ entity_type: string; entity_id: string; kind: string; payload_json: string }>;
    return rows.map((row) => ({ ...JSON.parse(row.payload_json) as Record<string, unknown>, entityType: row.entity_type, entityId: row.entity_id, kind: row.kind }));
  }

  audit(actor: string, action: string, target: string | null, result: 'allow' | 'deny' | 'error'): void {
    this.db.prepare('INSERT INTO audit(id,actor,action,target,result,at) VALUES (?,?,?,?,?,?)')
      .run(randomBytes(12).toString('hex'), actor, action, target, result, Date.now());
  }

  auditLog(limit = 100): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT actor,action,target,result,at FROM audit ORDER BY at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
  }

  close(): void {
    this.db.close();
  }
}
