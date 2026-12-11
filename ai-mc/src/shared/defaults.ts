import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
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

/** 얕은 병합 + 1단계 중첩 객체 병합 (설정 파일 버전 호환용) */
export function mergeSettings(base: Settings, patch: Partial<Settings> | undefined | null): Settings {
  if (!patch) return structuredClone(base);
  const out: Record<string, unknown> = structuredClone(base) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const cur = out[k];
    if (cur && typeof cur === 'object' && !Array.isArray(cur) && v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = { ...(cur as object), ...(v as object) };
    } else {
      out[k] = v;
    }
  }
  return out as unknown as Settings;
}

export function uid(prefix = ''): string {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
