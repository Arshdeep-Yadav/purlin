import { createHash, randomBytes } from 'node:crypto';
import type { PurlinDb } from '@purlin/db';

export const SCOPES = ['read', 'write:issues', 'write:docs', 'write:boards'] as const;
export type Scope = typeof SCOPES[number];
/** Tokens are shown once and must not effectively live forever. */
export const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Stable per-token session id so long-lived agents can claim, heartbeat and release across HTTP requests. */
export function sessionFromToken(token: string): string {
  return hashToken(token).slice(0, 16);
}

/** Session identity derived from the immutable token id, not a caller-supplied name. */
export function sessionFromTokenId(id: string): string {
  return createHash('sha256').update(`purlin-session:${id}`).digest('hex').slice(0, 16);
}

function issueToken(): string {
  return `purlin_pat_${randomBytes(32).toString('base64url')}`;
}

export function createToken(db: PurlinDb, name: string, scopes: Scope[], ttlMs = TOKEN_TTL_MS): string {
  const unknown = scopes.filter((scope) => !(SCOPES as readonly string[]).includes(scope));
  if (unknown.length) throw new Error(`Unknown scope: ${unknown.join(', ')}`);
  const token = issueToken();
  const id = randomBytes(12).toString('hex');
  db.setSetting(`mcp.token.${hashToken(token)}`, JSON.stringify({ id, name, scopes, expiresAt: Date.now() + ttlMs }));
  return token;
}

export function authorize(db: PurlinDb, token: string, required: Scope): { ok: true; actor: { type: 'agent'; id: string; sessionId: string } } | { ok: false; code: 'invalid_token' | 'insufficient_scope'; reason: string } {
  const meta = db.getSetting(`mcp.token.${hashToken(token)}`);
  if (!meta) return { ok: false, code: 'invalid_token', reason: 'invalid token' };
  const parsed = JSON.parse(meta) as { id: string; name: string; scopes: string[]; expiresAt?: number };
  if (typeof parsed.expiresAt === 'number' && parsed.expiresAt <= Date.now()) {
    return { ok: false, code: 'invalid_token', reason: 'token expired' };
  }
  const scopes = new Set(parsed.scopes);
  if (!scopes.has(required)) return { ok: false, code: 'insufficient_scope', reason: `missing scope ${required}` };
  // The name is a human label, never an identity: two tokens may share a name.
  // Both actor id and session are bound to the immutable per-token id minted in
  // createToken, so neither can be forged by choosing a name or an env var.
  return { ok: true, actor: { type: 'agent', id: parsed.id, sessionId: sessionFromTokenId(parsed.id) } };
}
