// 두 렌더러 창이 공용으로 쓰는 안전한 IPC 브리지 (허용된 채널만)

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { ALL_FROM_STAGE, ALL_INVOKE, ALL_TO_RENDERER } from '../shared/ipc';

const invokeSet = new Set<string>(ALL_INVOKE);
const onSet = new Set<string>(ALL_TO_RENDERER);
const sendSet = new Set<string>(ALL_FROM_STAGE);

const api = {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
    if (!invokeSet.has(channel)) return Promise.reject(new Error(`blocked channel ${channel}`));
    return ipcRenderer.invoke(channel, ...args) as Promise<T>;
  },
  on(channel: string, fn: (payload: any) => void): () => void {
    if (!onSet.has(channel)) throw new Error(`blocked channel ${channel}`);
    const h = (_e: IpcRendererEvent, payload: unknown) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
  send(channel: string, payload?: unknown): void {
    if (!sendSet.has(channel)) throw new Error(`blocked channel ${channel}`);
    ipcRenderer.send(channel, payload);
  },
};

contextBridge.exposeInMainWorld('mc', api);

export type McApi = typeof api;
