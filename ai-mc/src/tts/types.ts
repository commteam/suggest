import type { LipsyncMode, TTSProviderId, TTSSettings, Viseme, VoiceOption, WordMark } from '@shared/types';

export interface TTSRequest {
  text: string;
  settings: TTSSettings;
  /** 큐 항목 개별 속도 (null 이면 settings.rate) */
  rate: number;
}

export interface TTSResult {
  audio: Buffer;
  mime: string;
  visemes: Viseme[];
  words: WordMark[];
  /** 알 수 없으면 0 (렌더러가 디코딩 후 계산) */
  durationMs: number;
  lipsync: LipsyncMode;
}

export interface SecretReader {
  get(name: 'azureKey' | 'elevenKey' | 'googleKey' | 'clovaId' | 'clovaSecret'): string;
}

/** 모든 TTS 공급자가 구현하는 인터페이스. 새 공급자는 이것만 구현해서 registry 에 등록하면 된다. */
export interface TTSProvider {
  readonly id: TTSProviderId;
  /** 캐시 키에 들어갈 음성 식별 정보 (음성·높낮이 등) */
  voiceKey(s: TTSSettings): string;
  isConfigured(): { ok: boolean; reason?: string };
  synthesize(req: TTSRequest, signal?: AbortSignal): Promise<TTSResult>;
  listVoices?(s: TTSSettings): Promise<VoiceOption[]>;
  /** 연결 상태 확인 (가벼운 요청) */
  check?(s: TTSSettings): Promise<void>;
}

export class TTSNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TTSNetworkError';
  }
}

export class TTSConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TTSConfigError';
  }
}

/** fetch 실패를 네트워크 오류로 분류 */
export async function fetchOrNetworkError(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new TTSNetworkError(`네트워크 연결 실패: ${(err as Error).message}`);
  }
}

export async function httpError(res: Response, label: string): Promise<Error> {
  let body = '';
  try {
    body = (await res.text()).slice(0, 300);
  } catch {
    /* ignore */
  }
  if (res.status === 401 || res.status === 403) return new TTSConfigError(`${label}: 인증 실패 (API 키·지역 확인) ${body}`);
  if (res.status >= 500) return new TTSNetworkError(`${label}: 서버 오류 ${res.status}`);
  return new Error(`${label}: HTTP ${res.status} ${body}`);
}
