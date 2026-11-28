import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CUSTOM_PROVIDERS_KEY, CustomProviderError, addCustomProvider, clearCustomProviderKey,
  mintCustomProvider, readCustomProviders, removeCustomProvider,
  type CustomProviderPolicy, type SettingStore,
} from './custom-providers.js';

function fakeStore(initial: Record<string, string> = {}, withDelete = true): {
  store: SettingStore;
  values: Map<string, string>;
  deleted: string[];
} {
  const values = new Map(Object.entries(initial));
  const deleted: string[] = [];
  const base = {
    getSetting: (key: string) => values.get(key) ?? null,
    setSetting: (key: string, value: string) => { values.set(key, value); },
  };
  const store: SettingStore = withDelete
    ? { ...base, deleteSetting: (key: string) => { values.delete(key); deleted.push(key); } }
    : base;
  return { store, values, deleted };
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof CustomProviderError ? error.code : 'OTHER';
  }
  return 'NONE';
}

const cloudInput = { label: 'My API', kind: 'cloud' as const, baseUrl: 'https://custom.example/v1', model: 'model-1' };
const localInput = { label: 'My Local', kind: 'local' as const, baseUrl: 'http://localhost:1234/v1', model: 'local-model' };
const openPolicy: CustomProviderPolicy = { cloudAllowed: true, localOnly: false };

describe('custom provider validation and persistence', () => {
  it('mints an id from a slugified label plus a short suffix', () => {
    const provider = mintCustomProvider({ ...cloudInput, label: 'My Cool API!' }, openPolicy, 'a1b2c3');
    expect(provider.id).toBe('my-cool-api-a1b2c3');
    expect(provider.custom).toBe(true);
    expect(provider.baseUrl).toBe(cloudInput.baseUrl);
  });

  it('rejects bad labels, kinds, urls and models with typed errors', () => {
    expect(codeOf(() => mintCustomProvider({ ...cloudInput, label: '  ' }, openPolicy, 'abc'))).toBe('INVALID_LABEL');
    expect(codeOf(() => mintCustomProvider({ ...cloudInput, label: 'x'.repeat(81) }, openPolicy, 'abc'))).toBe('INVALID_LABEL');
    expect(codeOf(() => mintCustomProvider({ ...cloudInput, kind: 'other' as 'cloud' }, openPolicy, 'abc'))).toBe('INVALID_KIND');
    expect(codeOf(() => mintCustomProvider({ ...cloudInput, baseUrl: 'ftp://custom.example/v1' }, openPolicy, 'abc'))).toBe('INVALID_BASE_URL');
    expect(codeOf(() => mintCustomProvider({ ...cloudInput, baseUrl: 'not a url' }, openPolicy, 'abc'))).toBe('INVALID_BASE_URL');
    expect(codeOf(() => mintCustomProvider({ ...cloudInput, model: '' }, openPolicy, 'abc'))).toBe('INVALID_MODEL');
    expect(codeOf(() => mintCustomProvider({ ...cloudInput, model: 'm'.repeat(121) }, openPolicy, 'abc'))).toBe('INVALID_MODEL');
  });

  it('requires loopback hosts for local providers and workspace opt-in for cloud', () => {
    expect(codeOf(() => mintCustomProvider(
      { ...localInput, baseUrl: 'http://192.168.1.9:1234/v1' }, openPolicy, 'abc',
    ))).toBe('LOOPBACK_REQUIRED');
    expect(mintCustomProvider(localInput, openPolicy, 'abc').id).toBe('my-local-abc');
    expect(codeOf(() => mintCustomProvider(cloudInput, { cloudAllowed: false, localOnly: false }, 'abc'))).toBe('CLOUD_NOT_ALLOWED');
    expect(codeOf(() => mintCustomProvider(cloudInput, { cloudAllowed: true, localOnly: true }, 'abc'))).toBe('CLOUD_NOT_ALLOWED');
  });

  it('adds, lists and removes providers from the JSON setting', () => {
    const { store, values } = fakeStore();
    const added = addCustomProvider(store, localInput, openPolicy, 'a1');
    expect(added).toHaveLength(1);
    expect(JSON.parse(values.get(CUSTOM_PROVIDERS_KEY)!)).toEqual(added);
    expect(readCustomProviders(store)).toEqual(added);
    const second = addCustomProvider(store, { ...cloudInput, label: 'Other API' }, openPolicy, 'b2');
    expect(second.map((item) => item.id)).toEqual(['my-local-a1', 'other-api-b2']);
    expect(removeCustomProvider(store, 'my-local-a1').map((item) => item.id)).toEqual(['other-api-b2']);
    expect(removeCustomProvider(store, 'missing')).toHaveLength(1);
  });

  it('treats corrupt or malformed stored JSON as an empty list', () => {
    expect(readCustomProviders(fakeStore({ [CUSTOM_PROVIDERS_KEY]: '{not json' }).store)).toEqual([]);
    expect(readCustomProviders(fakeStore({ [CUSTOM_PROVIDERS_KEY]: '"a string"' }).store)).toEqual([]);
    expect(readCustomProviders(fakeStore({
      [CUSTOM_PROVIDERS_KEY]: JSON.stringify([{ id: 'ok', label: 'Ok', kind: 'local', baseUrl: 'http://127.0.0.1:1/v1', model: 'm' }, 7]),
    }).store)).toHaveLength(1);
    expect(removeCustomProvider(fakeStore({ [CUSTOM_PROVIDERS_KEY]: '{not json' }).store, 'x')).toEqual([]);
  });

  it('clears a key with deleteSetting when available, otherwise overwrites with an empty string', () => {
    const withDelete = fakeStore({ 'ai.key.custom-1': 'cipher' });
    clearCustomProviderKey(withDelete.store, 'custom-1');
    expect(withDelete.deleted).toEqual(['ai.key.custom-1']);

    // PurlinDb has no deleteSetting: an empty cipher makes readKey() return ''.
    const fallback = fakeStore({ 'ai.key.custom-1': 'cipher' }, false);
    clearCustomProviderKey(fallback.store, 'custom-1');
    expect(fallback.values.get('ai.key.custom-1')).toBe('');
  });
});

// ---- Main-process IPC wiring (real temp workspace, mocked Electron) ----

const ipc = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  lifecycle: new Map<string, () => void>(),
}));

vi.mock('electron', () => ({
  app: {
    whenReady: () => Promise.resolve(),
    on: vi.fn((event: string, listener: () => void) => { ipc.lifecycle.set(event, listener); }),
    getPath: vi.fn(() => ''),
    quit: vi.fn(),
  },
  Menu: { setApplicationMenu: vi.fn() },
  ipcMain: {
    handle: vi.fn((channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => {
      ipc.handlers.set(channel, listener);
    }),
    on: vi.fn(),
  },
  BrowserWindow: class {
    static getAllWindows() { return []; }
    webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn(), send: vi.fn() };
    loadURL = vi.fn(() => Promise.resolve());
    loadFile = vi.fn(() => Promise.resolve());
    once = vi.fn();
    on = vi.fn();
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  safeStorage: {
    isAsyncEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'test',
    encryptStringAsync: vi.fn(async (value: string) => Buffer.from(`enc:${value}`, 'utf8')),
    decryptStringAsync: vi.fn(async (buffer: Buffer) => ({
      result: buffer.toString('utf8').slice(4), shouldReEncrypt: false,
    })),
  },
  shell: { openExternal: vi.fn(), openPath: vi.fn() },
}));
vi.mock('./scheduler.js', () => ({ startScheduler: () => vi.fn() }));

let dir = '';
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-custom-providers-'));
  process.env.PURLIN_WORKSPACE = dir;
  await import('./index.js');
  await vi.waitFor(() => expect(ipc.handlers.has('ai:custom-list')).toBe(true));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(() => {
  try { ipc.lifecycle.get('window-all-closed')?.(); } catch { /* already closed */ }
  delete process.env.PURLIN_WORKSPACE;
  fs.rmSync(dir, { recursive: true, force: true });
});

async function invoke(channel: string, ...args: unknown[]): Promise<any> {
  const handler = ipc.handlers.get(channel);
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return Promise.resolve(handler({}, ...args));
}

describe('custom provider IPC handlers', () => {
  it('lists, adds and removes custom providers through the fixed channels', async () => {
    expect(await invoke('ai:custom-list')).toEqual([]);
    const added = await invoke('ai:custom-add', localInput);
    expect(added).toHaveLength(1);
    expect(added[0].id).toMatch(/^my-local-[0-9a-f]+$/);
    expect(added[0].custom).toBe(true);
    expect(await invoke('ai:custom-list')).toEqual(added);
    expect(await invoke('ai:custom-remove', added[0].id)).toEqual([]);
  });

  it('surfaces validation failures to the renderer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(invoke('ai:custom-add', {
      label: 'Bad', kind: 'local', baseUrl: 'https://remote.example/v1', model: 'm',
    })).rejects.toThrow(/loopback/i);
    await expect(invoke('ai:custom-add', {
      label: 'Cloud', kind: 'cloud', baseUrl: 'https://remote.example/v1', model: 'm',
    })).rejects.toThrow(/Cloud AI is not enabled/);
  });

  it('shows a configured custom cloud provider with a key last4 in aiStatus', async () => {
    await invoke('ai:setSettings', { localOnly: false, cloudAllowed: true, consentLevel: 'S2' });
    const added = await invoke('ai:custom-add', cloudInput);
    const id = added[0].id;
    const withKey = await invoke('ai:configure', id, 'abcd1234');
    const status = withKey.find((item: { id: string }) => item.id === id);
    expect(status).toMatchObject({ id, custom: true, configured: true, last4: '1234' });
    expect(await invoke('ai:custom-remove', id)).toEqual([]);
    const after = await invoke('ai:status');
    expect(after.some((item: { id: string }) => item.id === id)).toBe(false);
  });

  it('resolves a custom provider id for proposals and whitelists it in the profile', async () => {
    await invoke('ai:setSettings', { localOnly: false, cloudAllowed: true, consentLevel: 'S1' });
    const added = await invoke('ai:custom-add', cloudInput);
    const id = added[0].id;
    const profile = await invoke('profile:save', {
      displayName: 'A', role: 'B', timezone: 'UTC', avatarIcon: 'fi-h', providerId: id,
    });
    expect(profile.providerId).toBe(id);

    await invoke('ai:configure', id, 'cloud-secret-1234');
    const other = await invoke('ai:custom-add', { ...cloudInput, label: 'Other API' });
    const otherId = other[0].id;
    await invoke('ai:configure', otherId, 'other-secret-9999');
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'plain answer' } }] }) } as Response;
    }));

    const result = await invoke('ai:propose', 'manageWithTools', [
      { type: 'help', id: 'kanban', text: 'Drag cards; token=other-secret-9999', sensitivity: 'S0' },
    ]);
    expect(result.providerId).toBe(id);
    expect(result.egress).toBe(true);
    expect(urls[0]).toContain(`${cloudInput.baseUrl}/chat/completions`);
    expect(result.redactionKinds).toContain('configured_key');
    await invoke('ai:custom-remove', id);
    await invoke('ai:custom-remove', otherId);
  });
});
