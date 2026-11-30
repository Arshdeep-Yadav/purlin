import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Actor, DomainError, Result } from '@purlin/core';
import { PurlinDb } from '@purlin/db';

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
    encryptStringAsync: vi.fn(),
    decryptStringAsync: vi.fn(),
  },
  shell: { openExternal: vi.fn(), openPath: vi.fn() },
}));
vi.mock('./scheduler.js', () => ({ startScheduler: () => vi.fn() }));

let dir = '';
let main: typeof import('./index.js');
let dispatchSpy: { mockRestore(): void } | undefined;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-actor-ipc-'));
  process.env.PURLIN_WORKSPACE = dir;
  main = await import('./index.js');
  await vi.waitFor(() => expect(ipc.handlers.has('cmd:dispatch')).toBe(true));
});

afterEach(() => {
  dispatchSpy?.mockRestore();
  dispatchSpy = undefined;
});

afterAll(() => {
  // Release the main process' SQLite handle before removing the temp workspace.
  try { ipc.lifecycle.get('window-all-closed')?.(); } catch { /* already closed */ }
  delete process.env.PURLIN_WORKSPACE;
  fs.rmSync(dir, { recursive: true, force: true });
});

function validate(actor: unknown): Result<Actor, DomainError> {
  const exported = (main as unknown as {
    validateCommandActor?: (input: unknown) => Result<Actor, DomainError>;
  }).validateCommandActor;
  if (!exported) throw new Error('validateCommandActor is not exported');
  return exported(actor);
}

async function invokeDispatch(command: unknown): Promise<unknown> {
  const handler = ipc.handlers.get('cmd:dispatch');
  if (!handler) throw new Error('cmd:dispatch is not registered');
  return Promise.resolve(handler({}, command));
}

describe('cmd:dispatch actor boundary', () => {
  it('accepts every valid actor shape unchanged', () => {
    const local = { type: 'user' as const, id: 'local' };
    const agent = { type: 'agent' as const, id: 'codex', sessionId: 's1' };
    const system = { type: 'system' as const, id: 'scheduler' };
    for (const actor of [local, agent, system]) {
      expect(validate(actor)).toEqual({ ok: true, value: actor });
    }
    expect(validate({ type: 'agent', id: 'codex', sessionId: '' })).toEqual({
      ok: true, value: { type: 'agent', id: 'codex', sessionId: '' },
    });
  });

  it('rejects unknown actor types, blank or oversized ids and bad session ids', () => {
    const bad = [
      { type: 'root', id: 'x' },
      { type: 'user', id: '' },
      { type: 'user', id: '   ' },
      { type: 'user', id: 7 },
      { type: 'user', id: 'x'.repeat(121) },
      { type: 'agent', id: 'codex', sessionId: 7 },
      { type: 'agent', id: 'codex', sessionId: 's'.repeat(121) },
      null,
      undefined,
    ];
    for (const actor of bad) {
      const result = validate(actor);
      expect(result.ok, JSON.stringify(actor)).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_ACTOR');
        expect(result.error.message).toMatch(/actor/i);
      }
    }
  });

  it('rejects a bad actor at the IPC boundary without ever calling db.dispatch', async () => {
    dispatchSpy = vi.spyOn(PurlinDb.prototype, 'dispatch');
    const command = {
      type: 'issue.create', commandId: 'ipc-bad-actor',
      actor: { type: 'user', id: '' }, input: { title: 'Never persisted' },
    };
    const response = await invokeDispatch(command);
    expect(response).toMatchObject({ ok: false, error: { code: 'INVALID_ACTOR', message: expect.stringMatching(/actor/i) } });
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('refuses agent-actor approvals and rule changes without touching the DB', async () => {
    dispatchSpy = vi.spyOn(PurlinDb.prototype, 'dispatch');
    const types = ['approval.decide', 'approval.revert', 'review.decide', 'memory.decide',
      'guidance.save', 'recipe.save', 'recipe.activate', 'agent.activity.resolve'];
    for (const type of types) {
      const response = await invokeDispatch({
        type, commandId: `ipc-human-only-${type}`,
        actor: { type: 'agent', id: 'codex', sessionId: 's1' }, input: {},
      });
      expect(response, type).toMatchObject({
        ok: false, error: { code: 'HUMAN_REQUIRED', message: expect.stringMatching(/human/i) },
      });
    }
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('replaces a renderer-supplied user actor with the main-process human actor', async () => {
    dispatchSpy = vi.spyOn(PurlinDb.prototype, 'dispatch');
    const command = {
      type: 'approval.decide', commandId: 'ipc-spoofed-human',
      actor: { type: 'user', id: 'attacker@elsewhere' }, input: { id: 'nope', decision: 'approve' },
    };
    await invokeDispatch(command);
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const forwarded = (dispatchSpy as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]![0] as { actor: Actor };
    expect(forwarded.actor).toEqual({ type: 'user', id: 'local' });
    expect(command.actor.id).toBe('attacker@elsewhere');
  });

  it('forwards an unchanged valid command to db.dispatch', async () => {
    dispatchSpy = vi.spyOn(PurlinDb.prototype, 'dispatch');
    const command = {
      type: 'issue.create', commandId: 'ipc-good-actor',
      actor: { type: 'user', id: 'local' }, input: { title: 'Persisted by IPC' },
    };
    const response = await invokeDispatch(command);
    expect(response).toMatchObject({ ok: true });
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    expect(dispatchSpy).toHaveBeenCalledWith(command);
  });
});
