import type { AiFailure } from '../shared';

export type SafeResult<T> = { ok: true; value: T } | { ok: false; error: string };

function isFailure(value: unknown): value is AiFailure {
  return !!value && typeof value === 'object' && 'ok' in value && value.ok === false;
}

function messageOf(value: unknown): string {
  const raw = isFailure(value) && typeof value.message === 'string'
    ? value.message
    : value instanceof Error ? value.message : String(value);
  return raw.trim() || 'The assistant could not complete this request.';
}

export async function safePropose<T>(call: () => Promise<T | AiFailure>): Promise<SafeResult<T>> {
  try {
    const response = await call();
    if (isFailure(response)) return { ok: false, error: messageOf(response) };
    return { ok: true, value: response as T };
  } catch (error) {
    return { ok: false, error: messageOf(error) };
  }
}
