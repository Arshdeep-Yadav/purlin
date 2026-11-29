import { contextBridge, ipcRenderer } from 'electron';
import type { Bootstrap, PurlinApi } from '../shared';
import { createBridge } from './bridge.js';

const bootstrap = ipcRenderer.sendSync('workspace:bootstrap-sync') as Bootstrap | null;

// One invoke boundary; createBridge owns the 70 channel strings and method arities.
const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args);
const bridged = createBridge(invoke) as unknown as Omit<PurlinApi, 'bootstrap' | 'onPresentationSlide' | 'onEgress'>;

const api: PurlinApi = Object.freeze({
  ...bridged,
  bootstrap,
  onPresentationSlide: (callback: (index: number, step?: number) => void) => {
    ipcRenderer.on('presentation:slide', (_event, index: number, step?: number) => callback(index, step));
  },
  onEgress: (callback: (active: boolean) => void) => {
    ipcRenderer.on('egress', (_event, active: boolean) => callback(active));
  },
});

contextBridge.exposeInMainWorld('purlin', api);
