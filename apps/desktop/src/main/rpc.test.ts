import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IpcMainInvokeEvent } from 'electron';
import { createIpcHandler } from './rpc.js';

type Registered = (event: IpcMainInvokeEvent, ...args: never[]) => Promise<unknown>;
type LooseListener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

function fakeIpcMain() {
  const handlers = new Map<string, Registered>();
  const ipcMain = {
    handle: vi.fn((channel: string, listener: Registered) => { handlers.set(channel, listener); }),
    on: vi.fn(),
  };
  const listenerFor = (channel: string): LooseListener => {
    const registered = handlers.get(channel);
    if (!registered) throw new Error(`no handler registered for ${channel}`);
    return registered as LooseListener;
  };
  return { ipcMain, handlers, listenerFor };
}

afterEach(() => vi.restoreAllMocks());

describe('WorkspaceRpc', () => {
  it('registers listeners under their channel and returns the awaited value', async () => {
    const { ipcMain, listenerFor } = fakeIpcMain();
    const handle = createIpcHandler(ipcMain, () => true);
    handle('cmd:dispatch', async (_event, command: unknown) => ({ ok: true, value: command }));

    expect(ipcMain.handle).toHaveBeenCalledTimes(1);
    await expect(listenerFor('cmd:dispatch')({}, { type: 'issue.create' })).resolves.toEqual({
      ok: true,
      value: { type: 'issue.create' },
    });
  });

  it('rejects every handled channel while the workspace is locked, without logging', async () => {
    const { ipcMain, listenerFor } = fakeIpcMain();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const handle = createIpcHandler(ipcMain, () => false);
    handle('workspace:info', () => ({ path: 'secret' }));

    await expect(listenerFor('workspace:info')({})).rejects.toThrow('Workspace is locked');
    expect(error).not.toHaveBeenCalled();
  });

  it('logs a synchronous listener throw once with its channel and rethrows it', async () => {
    const { ipcMain, listenerFor } = fakeIpcMain();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boom = new Error('sync boom');
    const handle = createIpcHandler(ipcMain, () => true);
    handle('recipe:save', () => { throw boom; });

    await expect(listenerFor('recipe:save')({})).rejects.toBe(boom);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith('purlin ipc recipe:save failed', boom);
  });

  it('logs an asynchronous listener rejection once with its channel and rethrows it', async () => {
    const { ipcMain, listenerFor } = fakeIpcMain();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boom = new Error('async boom');
    const handle = createIpcHandler(ipcMain, () => true);
    handle('agent:plan', async () => { throw boom; });

    await expect(listenerFor('agent:plan')({})).rejects.toBe(boom);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith('purlin ipc agent:plan failed', boom);
  });

  it('does not register the synchronous bootstrap channel', () => {
    const { ipcMain, handlers } = fakeIpcMain();
    const handle = createIpcHandler(ipcMain, () => true);
    handle('cmd:dispatch', () => null);

    expect([...handlers.keys()]).not.toContain('workspace:bootstrap-sync');
    expect(ipcMain.on).not.toHaveBeenCalled();
  });
});
