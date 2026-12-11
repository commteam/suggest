// 렌더러에서 쓰는 window.mc 타입

export interface McBridge {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  on(channel: string, fn: (payload: any) => void): () => void;
  send(channel: string, payload?: unknown): void;
}

declare global {
  interface Window {
    mc: McBridge;
  }
}

export const mc = (): McBridge => window.mc;
