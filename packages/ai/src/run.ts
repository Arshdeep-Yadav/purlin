import { randomUUID } from 'node:crypto';
import { evaluate } from './policy.js';
import { complete, parseProposal, ProviderFailure, type FetchLike } from './providers.js';
import { redact } from './redactor.js';
import type { AiError, AiResponse, AiRequest } from './types.js';

export class AiFailure extends Error {
  constructor(readonly info: AiError) {
    super(info.message);
  }
}

export async function runAiRequest(
  request: AiRequest,
  apiKey: string,
  fetchImpl?: FetchLike,
  configuredKeys: string[] = [],
  nonce: string = randomUUID(),
): Promise<AiResponse> {
  const policy = evaluate(request);
  if (!policy.ok) throw new AiFailure(policy.error);
  if (request.provider.kind === 'cloud' && !apiKey) {
    throw new AiFailure({ code: 'NO_KEY', message: 'No API key configured for this provider' });
  }

  const serialized = request.context
    .map((ref) => `[${ref.type}:${ref.id} sensitivity=${ref.sensitivity}]\n${ref.text}`)
    .join('\n\n');
  const redacted = redact(serialized, configuredKeys.length > 0 ? configuredKeys : [apiKey]);
  let raw: string;
  try {
    raw = await complete(request, redacted.text, apiKey, fetchImpl, { nonce });
  } catch (error) {
    if (error instanceof ProviderFailure) throw new AiFailure(error.info);
    throw new AiFailure({
      code: 'PROVIDER_ERROR',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  const proposal = parseProposal(request.action, raw);
  return {
    text: raw,
    proposal,
    redactions: redacted.count,
    redactionKinds: redacted.kinds,
    providerId: request.provider.id,
    model: request.provider.model,
    egress: request.provider.kind === 'cloud',
  };
}
