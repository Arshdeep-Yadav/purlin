import { randomBytes } from 'node:crypto';
import type { AiProviderConfig, AiProviderConfigInput } from '../shared.js';

export type { AiProviderConfigInput } from '../shared.js';

export const CUSTOM_PROVIDERS_KEY = 'ai.customProviders';
const KEY_PREFIX = 'ai.key.';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

/** The part of PurlinDb this module needs; keeps validation independent of Electron. */
export interface SettingStore {
  getSetting(key: string): string | null;
  setSetting(key: string, value: string): void;
  deleteSetting?(key: string): void;
}

export type CustomProviderPolicy = { cloudAllowed: boolean; localOnly: boolean };

export type CustomProviderErrorCode =
  | 'INVALID_LABEL' | 'INVALID_KIND' | 'INVALID_BASE_URL' | 'INVALID_MODEL'
  | 'LOOPBACK_REQUIRED' | 'CLOUD_NOT_ALLOWED';

export class CustomProviderError extends Error {
  readonly name = 'CustomProviderError';
  constructor(readonly code: CustomProviderErrorCode, message: string, readonly field: string) {
    super(message);
  }
}

function httpUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  const candidate = value.trim();
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function slugify(label: string): string {
  const slug = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return slug || 'provider';
}

/** Pure validation: no store, no Electron, no clock. The id suffix is injectable for tests. */
export function mintCustomProvider(
  input: AiProviderConfigInput,
  policy: CustomProviderPolicy,
  suffix: string = randomBytes(3).toString('hex'),
): AiProviderConfig {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 80) {
    throw new CustomProviderError('INVALID_LABEL', 'Label must be 1 to 80 characters', 'label');
  }
  const kind = input?.kind;
  if (kind !== 'local' && kind !== 'cloud') {
    throw new CustomProviderError('INVALID_KIND', 'Kind must be local or cloud', 'kind');
  }
  const url = httpUrl(input?.baseUrl);
  if (!url) {
    throw new CustomProviderError('INVALID_BASE_URL', 'Base URL must be an http(s) URL', 'baseUrl');
  }
  const model = typeof input?.model === 'string' ? input.model.trim() : '';
  if (!model || model.length > 120) {
    throw new CustomProviderError('INVALID_MODEL', 'Model must be 1 to 120 characters', 'model');
  }
  if (kind === 'local' && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new CustomProviderError('LOOPBACK_REQUIRED', 'A local provider must use a loopback URL (127.0.0.1 or localhost)', 'baseUrl');
  }
  if (kind === 'cloud' && (!policy.cloudAllowed || policy.localOnly)) {
    throw new CustomProviderError('CLOUD_NOT_ALLOWED', 'Cloud AI is not enabled for this workspace', 'kind');
  }
  return {
    id: `${slugify(label)}-${suffix}`,
    label, kind, baseUrl: url.toString(), model, custom: true,
  };
}

/** Defensive read: corrupt JSON, wrong shapes, bad URLs and non-loopback locals are dropped. */
function normalizeStored(value: unknown): AiProviderConfig | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id || typeof record.label !== 'string') return null;
  if (typeof record.model !== 'string' || (record.kind !== 'local' && record.kind !== 'cloud')) return null;
  const url = httpUrl(record.baseUrl);
  if (!url || (record.kind === 'local' && !LOOPBACK_HOSTS.has(url.hostname))) return null;
  return {
    id: record.id.slice(0, 120),
    label: record.label.slice(0, 80),
    kind: record.kind,
    baseUrl: url.toString(),
    model: record.model.slice(0, 120),
    custom: true,
  };
}

export function readCustomProviders(store: SettingStore | null): AiProviderConfig[] {
  if (!store) return [];
  try {
    const raw = store.getSetting(CUSTOM_PROVIDERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeStored).filter((item): item is AiProviderConfig => item !== null);
  } catch {
    return [];
  }
}

function saveCustomProviders(store: SettingStore, providers: AiProviderConfig[]): AiProviderConfig[] {
  store.setSetting(CUSTOM_PROVIDERS_KEY, JSON.stringify(providers));
  return providers;
}

export function addCustomProvider(
  store: SettingStore,
  input: AiProviderConfigInput,
  policy: CustomProviderPolicy,
  suffix?: string,
): AiProviderConfig[] {
  const provider = mintCustomProvider(input, policy, suffix);
  return saveCustomProviders(store, [...readCustomProviders(store), provider]);
}

export function removeCustomProvider(store: SettingStore, id: string): AiProviderConfig[] {
  const key = typeof id === 'string' ? id : '';
  return saveCustomProviders(store, readCustomProviders(store).filter((item) => item.id !== key));
}

/**
 * PurlinDb has no deleteSetting; an empty cipher makes readKey() treat the key
 * as absent, so overwrite with '' when deletion is unavailable.
 */
export function clearCustomProviderKey(store: SettingStore, id: string): void {
  const key = `${KEY_PREFIX}${id}`;
  if (typeof store.deleteSetting === 'function') store.deleteSetting(key);
  else store.setSetting(key, '');
}
