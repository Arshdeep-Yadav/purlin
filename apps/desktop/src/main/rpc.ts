import type { IpcMain, IpcMainInvokeEvent } from 'electron';

export type IpcListener = (event: IpcMainInvokeEvent, ...args: never[]) => unknown;
export type IpcHandle = (channel: string, listener: IpcListener) => void;

/**
 * WorkspaceRpc: one seam for every invoke handler.
 *
 * The small interface (`handle`) hides the lock check, argument forwarding and
 * the single logging/rethrow boundary, so callers only name a channel and a
 * listener. The synchronous `ipcMain.on` bootstrap channel deliberately stays
 * outside this seam.
 */
export function createIpcHandler(
  ipcMain: Pick<IpcMain, 'handle'>,
  isUnlocked: () => boolean,
): IpcHandle {
  return (channel, listener) => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isUnlocked()) throw new Error('Workspace is locked');
      try {
        return await listener(event, ...(args as never[]));
      } catch (error) {
        // One boundary for every handler: no failure disappears without a trace.
        console.error(`purlin ipc ${channel} failed`, error);
        throw error;
      }
    });
  };
}
