// 컨트롤 패널에서 쓰는 IPC 래퍼

import '@shared/bridge';
import { Invoke, ToControl } from '@shared/ipc';
import type {
  CharacterInfo,
  CueSheet,
  CueSheetSummary,
  DisplayInfo,
  PrecacheProgress,
  SecretName,
  SecretStatus,
  Settings,
  SpeakRequest,
  SpeechState,
  Toast,
  TTSProviderId,
  TTSStatus,
  ClipSource,
  VideoProviderInfo,
  VideoStatus,
  VoiceOption,
} from '@shared/types';

const mc = () => window.mc;

/** 마지막 읽기 요청 시각 (시작 지연 측정용) */
export const latency = { requestedAt: 0 };

export const api = {
  getSettings: () => mc().invoke<Settings>(Invoke.settingsGet),
  updateSettings: (patch: Partial<Settings>) => mc().invoke<Settings>(Invoke.settingsUpdate, patch),
  setSecret: (name: SecretName, value: string) => mc().invoke<void>(Invoke.secretsSet, name, value),
  secretStatus: () => mc().invoke<{ status: SecretStatus; encrypted: boolean }>(Invoke.secretsStatus),

  speak: (req: SpeakRequest) => {
    latency.requestedAt = performance.now();
    return mc().invoke<{ utteranceId: string } | null>(Invoke.speak, req);
  },
  stop: () => mc().invoke<void>(Invoke.stop),
  pause: () => mc().invoke<void>(Invoke.pause),
  resume: () => mc().invoke<void>(Invoke.resume),
  setEmotion: (e: string) => mc().invoke<void>(Invoke.setEmotion, e),
  playGesture: (g: string) => mc().invoke<void>(Invoke.playGesture, g),
  speechState: () => mc().invoke<SpeechState>(Invoke.stageState),

  listSheets: () => mc().invoke<CueSheetSummary[]>(Invoke.cuesList),
  loadSheet: (id: string) => mc().invoke<CueSheet | null>(Invoke.cuesLoad, id),
  saveSheet: (sheet: CueSheet) => mc().invoke<CueSheet>(Invoke.cuesSave, sheet),
  deleteSheet: (id: string) => mc().invoke<void>(Invoke.cuesDelete, id),
  importSheet: () => mc().invoke<CueSheet | null>(Invoke.cuesImport),
  exportSheet: (id: string) => mc().invoke<string | null>(Invoke.cuesExport, id),
  precache: (sheetId: string, itemIds: string[] | null) => mc().invoke<unknown>(Invoke.cuesPrecache, sheetId, itemIds),

  displays: () => mc().invoke<DisplayInfo[]>(Invoke.displaysList),
  voices: (p: TTSProviderId) => mc().invoke<VoiceOption[]>(Invoke.ttsVoices, p),
  ttsStatus: () => mc().invoke<TTSStatus>(Invoke.ttsStatus),
  ttsCheck: () => mc().invoke<TTSStatus>(Invoke.ttsCheck),
  clearCache: () => mc().invoke<number | void>(Invoke.ttsClearCache),
  openAssets: () => mc().invoke<void>(Invoke.openAssetsFolder),
  appInfo: () => mc().invoke<{ version: string; platform: string; userData: string; displays: number }>(Invoke.appInfo),
  characterInfo: () => mc().invoke<CharacterInfo | null>(Invoke.characterInfo),
  reloadCharacter: () => mc().invoke<void>(Invoke.reloadCharacter),

  videoProviders: () => mc().invoke<VideoProviderInfo[]>(Invoke.videoProviders),
  videoStatus: () => mc().invoke<VideoStatus>(Invoke.videoStatus),
  videoConnect: () => mc().invoke<void>(Invoke.videoConnect),
  videoDisconnect: () => mc().invoke<void>(Invoke.videoDisconnect),
  videoRenderIdle: () => mc().invoke<ClipSource | null>(Invoke.videoRenderIdle),
  videoClearCache: () => mc().invoke<number>(Invoke.videoClearCache),
  videoPreloadCue: (sheetId: string, cueId: string) => mc().invoke<boolean>(Invoke.videoPreloadCue, sheetId, cueId),
};

export const events = {
  onState: (fn: (s: SpeechState) => void) => mc().on(ToControl.state, fn),
  onPreview: (fn: (dataUrl: string) => void) => mc().on(ToControl.preview, fn),
  onCacheProgress: (fn: (p: PrecacheProgress) => void) => mc().on(ToControl.cacheProgress, fn),
  onToast: (fn: (t: Toast) => void) => mc().on(ToControl.toast, fn),
  onTTSStatus: (fn: (s: TTSStatus) => void) => mc().on(ToControl.ttsStatus, fn),
  onSettings: (fn: (s: Settings) => void) => mc().on(ToControl.settings, fn),
  onCharacterInfo: (fn: (i: CharacterInfo) => void) => mc().on(ToControl.characterInfo, fn),
  onVideoStatus: (fn: (s: VideoStatus) => void) => mc().on(ToControl.videoStatus, fn),
};

/** 입력란에 포커스가 있는지 (단축키 충돌 방지) */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((el as HTMLInputElement).type)) || el.isContentEditable;
}
