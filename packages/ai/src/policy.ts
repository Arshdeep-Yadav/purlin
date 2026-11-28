import type { AiError, AiRequest, ContextRef, Sensitivity } from './types.js';

const RANK: Record<Sensitivity, number> = { S0: 0, S1: 1, S2: 2, S3: 3 };

/**
 * Main-side authority for context sensitivity. The renderer's `sensitivity`
 * field is untrusted input: a caller can label a description S0 and a policy
 * that trusts the label would let it reach the cloud. Classification is based
 * only on what the ref actually carries (its type and id).
 */
const CONTENT_IDS = new Set([
  'description', 'descriptions', 'board', 'boards', 'decision', 'decisions',
  'workspace', 'issues', 'frames', 'request', 'context',
]);
const TITLE_IDS = new Set(['title', 'titles', 'status', 'state']);

export function classifyRef(ref: Pick<ContextRef, 'type' | 'id'>): 'S0' | 'S1' | 'S2' {
  const id = String(ref.id ?? '').trim().toLowerCase();
  if (CONTENT_IDS.has(id)) return 'S2';
  if (TITLE_IDS.has(id)) return 'S1';
  if (ref.type === 'issue' || ref.type === 'board' || ref.type === 'decision') return 'S2';
  if (ref.type === 'help') return 'S0';
  return 'S1';
}

type PolicyResult = { ok: true } | { ok: false; error: AiError };

const ALLOWED_HOSTS = new Set(['api.openai.com', 'api.anthropic.com', '127.0.0.1', 'localhost']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

const denied = (message: string, field?: string): PolicyResult => ({
  ok: false, error: { code: 'POLICY_DENIED', message, field },
});

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return '';
  }
}

/** Egress gate. Runs in Main, never in the renderer. */
export function evaluate(request: AiRequest): PolicyResult {
  const { provider, workspace } = request;
  const host = hostOf(provider.baseUrl);

  // Custom providers bypass the builtin allowlist only for the exact host stored
  // in Main settings. An unknown id or a tampered host is never trusted.
  if (provider.custom) {
    const configured = (request.customProviders ?? []).find((item) => item.id === provider.id);
    if (!configured || configured.kind !== provider.kind || hostOf(configured.baseUrl) !== host) {
      return denied('Custom provider does not match its configured host', 'baseUrl');
    }
  }

  if (provider.kind === 'local') {
    if (!LOOPBACK_HOSTS.has(host)) {
      return denied('A local provider must use loopback', 'baseUrl');
    }
    return { ok: true };
  }
  if (workspace.localOnly) {
    return denied('Local-only mode blocks cloud providers');
  }
  if (!workspace.cloudAllowed) {
    return denied('Cloud AI is not enabled for this workspace');
  }
  const worst = request.context.reduce<Sensitivity>(
    (max, ref) => {
      const classified = classifyRef(ref);
      return RANK[classified] > RANK[max] ? classified : max;
    },
    'S0',
  );
  if (RANK[worst] > RANK[workspace.consentLevel]) {
    return denied(`Context ${worst} exceeds consent level`, 'consentLevel');
  }
  if (provider.custom) {
    // A cloud-labelled custom provider must not quietly call a loopback service.
    if (LOOPBACK_HOSTS.has(host)) return denied('A cloud provider must not use loopback', 'baseUrl');
    return { ok: true };
  }
  if (!ALLOWED_HOSTS.has(host)) {
    return denied('Provider host is not allowlisted', 'baseUrl');
  }
  return { ok: true };
}
