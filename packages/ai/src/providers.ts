import { buildPrompt } from './prompt.js';
import type { AiError, AiRequest, Proposal } from './types.js';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface CompleteOptions {
  /** Total attempts, including the single bounded retry. Defaults to 2. */
  maxAttempts?: number;
  timeoutMs?: number;
  nonce?: string;
}

/** A terminal provider failure with an explicit, user-facing error code. */
export class ProviderFailure extends Error {
  readonly code = 'PROVIDER_ERROR' as const;
  readonly info: AiError;

  constructor(message: string) {
    super(message);
    this.name = 'ProviderFailure';
    this.info = { code: 'PROVIDER_ERROR', message };
  }
}

const DEFAULT_TIMEOUT_MS = 8000;

async function postOnce(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ProviderFailure('Provider request timed out'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fetchImpl(url, { ...init, signal: controller.signal }), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function complete(
  request: AiRequest,
  redactedContext: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
  options: CompleteOptions = {},
): Promise<string> {
  const attempts = Math.max(1, Math.min(2, options.maxAttempts ?? 2));
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const prompt = buildPrompt(request.action, request.context, redactedContext, options.nonce);
  const url = `${request.provider.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const init: RequestInit = {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: request.provider.model,
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      temperature: 0,
    }),
  };

  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await postOnce(fetchImpl, url, init, timeoutMs);
      if (!response.ok) throw new ProviderFailure(`Provider returned ${response.status}`);
      const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = payload.choices?.[0]?.message?.content;
      if (!content) throw new ProviderFailure('Provider returned no content');
      return content;
    } catch (error) {
      lastError = error;
    }
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new ProviderFailure(`Provider unavailable after ${attempts} attempt(s): ${message}`);
}

export function parseProposal(action: AiRequest['action'], raw: string): Proposal {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: 'text' };
  }
  if (typeof value !== 'object' || value === null) return { kind: 'text' };
  const record = value as Record<string, unknown>;
  if (action === 'splitIntoSubIssues' && Array.isArray(record.items)) {
    const items = record.items
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item) => ({ title: String(item.title ?? '').slice(0, 500), description: item.description ? String(item.description) : undefined }))
      .filter((item) => item.title.length > 0);
    if (items.length) return { kind: 'create_issues', items };
  }
  if (action === 'improveDescription' && typeof record.description === 'string') {
    return { kind: 'update_issue', patch: { description: record.description } };
  }
  if (action === 'generateSlides' && Array.isArray(record.slides)) {
    const slides = record.slides
      .filter((slide): slide is Record<string, unknown> => typeof slide === 'object' && slide !== null)
      .map((slide) => ({
        title: String(slide.title ?? '').slice(0, 120),
        bullets: Array.isArray(slide.bullets)
          ? slide.bullets.filter((bullet): bullet is string => typeof bullet === 'string').slice(0, 6).map((bullet) => bullet.slice(0, 200))
          : [],
      }))
      .filter((slide) => slide.title.length > 0);
    if (slides.length) return { kind: 'slides', slides };
    return { kind: 'text' };
  }
  if (action === 'manageWithTools') {
    if (typeof record.tool === 'string' && typeof record.arguments === 'object' && record.arguments !== null && !Array.isArray(record.arguments)) {
      return { kind: 'tool_call', tool: record.tool, arguments: record.arguments as Record<string, unknown> };
    }
    return { kind: 'text' };
  }
  if (action === 'draftAcceptanceCriteria' && Array.isArray(record.criteria)) {
    const lines = record.criteria.map((item) => `- [ ] ${String(item)}`).join('\n');
    return { kind: 'update_issue', patch: { description: lines } };
  }
  return { kind: 'text' };
}
