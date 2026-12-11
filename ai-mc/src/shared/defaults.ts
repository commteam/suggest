import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  avatarBackend: 'video',
  video: {
    provider: 'mock',
    liveAvatarId: '',
    liveQuality: 'high',
    liveSandbox: false,
    autoConnect: false,
    renderAvatarId: '',
    renderEngine: 'avatar_iv',
    renderFormat: 'webm',
    renderBackground: '#00b140',
    aspect: '9:16',
    idleSource: 'loop',
    crossfadeMs: 250,
    fit: { x: 0, y: 0, scale: 1 },
    chroma: { mode: 'auto', color: '#00b140', similarity: 0.18, smoothness: 0.08, spill: 0.12 },
    mockOffline: false,
  },
  badgeOverlay: { enabled: false, x: 0.56, y: 0.36, size: 0.045, opacity: 1 },
  stageDisplayId: null,
  controlDisplayId: null,
  singleMonitorTest: false,
  clickThrough: true,
  background: 'transparent',
  customBackground: '#00b140',
  quality: 'high',
  floorShadow: true,
  showFps: false,
  character: { x: 0, y: 0, scale: 1, mirror: false, rotationY: 0 },
  badge: null,
  tts: {
    provider: 'azure',
    fallbackProvider: 'sapi',
    azureRegion: 'koreacentral',
    azureVoice: 'ko-KR-SunHiNeural',
    sapiVoice: '',
    elevenVoiceId: '',
    elevenModel: 'eleven_multilingual_v2',
    googleVoice: 'ko-KR-Neural2-A',
    clovaSpeaker: 'vyuna',
    rate: 0,
    pitch: 0,
    volume: 100,
  },
  audioOutputDeviceId: 'default',
  nlp: { claudeEnabled: false, claudeModel: 'claude-opus-5-5', gestureDensity: 0.55 },
  playback: { whileSpeaking: 'queue' },
  lastCueSheetId: null,
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isObj(base) || !isObj(patch)) return structuredClone(patch);
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isObj(out[k]) && isObj(v) ? deepMerge(out[k], v) : structuredClone(v);
  }
  return out;
}

/** 중첩 객체까지 병합 (설정 파일 버전 호환 + 부분 갱신용) */
export function mergeSettings(base: Settings, patch: Partial<Settings> | undefined | null): Settings {
  if (!patch) return structuredClone(base);
  return deepMerge(structuredClone(base), patch) as Settings;
}

export function uid(prefix = ''): string {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
