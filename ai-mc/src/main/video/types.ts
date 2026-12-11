// AI 휴먼 영상 공급자 인터페이스. HeyGen 외에 DeepBrain AI·Tavus·D-ID 를 같은 형태로 추가한다.

import type { ClipSource, StreamSessionInfo, VideoAvatarSettings, VideoProviderId, VideoProviderInfo } from '@shared/types';
import type { MotionSpec } from './motion';

export class VideoNetworkError extends Error {
  override name = 'VideoNetworkError';
}
export class VideoConfigError extends Error {
  override name = 'VideoConfigError';
}

export interface RenderJob {
  kind: 'cue' | 'idle';
  /** 캐시 파일 이름(확장자 제외) */
  key: string;
  /** 캐시 폴더 */
  dir: string;
  text: string;
  audio: Buffer;
  audioMime: string;
  durationMs: number;
  motion: MotionSpec;
  settings: VideoAvatarSettings;
  onProgress?: (detail: string) => void;
}

export interface VideoProvider {
  readonly id: VideoProviderId;
  info(settings: VideoAvatarSettings): VideoProviderInfo;
  /** 대본 음성을 미리 렌더링한 영상으로 (캐시 폴더에 저장) */
  render?(job: RenderJob, signal?: AbortSignal): Promise<ClipSource>;
  /** 렌더 결과를 가르는 공급자 설정값 (캐시 키에 들어감) */
  renderKey(settings: VideoAvatarSettings): string;
  /** 실시간 스트리밍 세션 시작 → Stage 가 접속할 정보 */
  startSession?(settings: VideoAvatarSettings): Promise<StreamSessionInfo>;
  stopSession?(sessionId: string): Promise<void>;
}

export interface SecretGetter {
  get(name: 'heygenKey' | 'liveAvatarKey' | 'deepbrainAppId' | 'deepbrainUserKey' | 'tavusKey' | 'didKey'): string;
}

/** fetch 래퍼: 네트워크 오류와 HTTP 오류를 구분해서 던진다 */
export async function httpJson<T>(url: string, init: RequestInit & { timeoutMs?: number }, what: string): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), init.timeoutMs ?? 30000);
  const outer = init.signal;
  outer?.addEventListener('abort', () => ctl.abort(), { once: true });
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: ctl.signal });
  } catch (err) {
    if (outer?.aborted) throw new DOMException('aborted', 'AbortError');
    throw new VideoNetworkError(`${what}: 네트워크 연결 실패 (${(err as Error).message})`);
  } finally {
    clearTimeout(timer);
  }
  const body = await res.text();
  let json: unknown = null;
  try {
    json = body ? JSON.parse(body) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const msg = pickMessage(json) ?? body.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new VideoConfigError(`${what}: 인증 실패 (${res.status}) ${msg}`);
    throw new Error(`${what}: HTTP ${res.status} ${msg}`);
  }
  return json as T;
}

function pickMessage(j: unknown): string | null {
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  const e = o['error'];
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && typeof (e as Record<string, unknown>)['message'] === 'string') return (e as Record<string, string>)['message'];
  if (typeof o['message'] === 'string') return o['message'] as string;
  return null;
}
