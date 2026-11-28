interface RedactionResult {
  text: string;
  count: number;
  kinds: string[];
}

const RULES: Array<{ kind: string; pattern: RegExp }> = [
  { kind: 'openai_key', pattern: /sk-[A-Za-z0-9_-]{16,}/g },
  { kind: 'github_key', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { kind: 'github_pat', pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { kind: 'slack_key', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { kind: 'aws_key', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'bearer', pattern: /\bBearer\s+[A-Za-z0-9._~-]{16,}/g },
  { kind: 'private_key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'env_assignment', pattern: /^[A-Z][A-Z0-9_]{2,}=.+$/gm },
  { kind: 'long_token', pattern: /\b[A-Za-z0-9_-]{48,}\b/g },
];

/** Redacts secrets from an outbound payload. Never mutates the input. */
export function redact(input: string, configuredKeys: string[] = []): RedactionResult {
  let text = input;
  const kinds: string[] = [];
  let count = 0;

  // BYOK values are exact literals supplied by the host; they may not match any
  // generic pattern. Replace them before the pattern rules so a key can never
  // survive in the outbound payload.
  for (const key of configuredKeys) {
    if (typeof key !== 'string' || key.length < 4 || !text.includes(key)) continue;
    text = text.split(key).join('[REDACTED:configured_key]');
    count += 1;
    if (!kinds.includes('configured_key')) kinds.push('configured_key');
  }

  for (const rule of RULES) {
    text = text.replace(rule.pattern, () => {
      count += 1;
      if (!kinds.includes(rule.kind)) kinds.push(rule.kind);
      return `[REDACTED:${rule.kind}]`;
    });
  }
  return { text, count, kinds };
}
