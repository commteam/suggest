// IPC 채널 이름. Main 프로세스가 두 창 사이를 중계한다.

/** 렌더러 → Main (invoke: 응답 있음) */
export const Invoke = {
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  secretsSet: 'secrets:set',
  secretsStatus: 'secrets:status',
  speak: 'speech:speak',
  stop: 'speech:stop',
  pause: 'speech:pause',
  resume: 'speech:resume',
  setEmotion: 'stage:setEmotion',
  playGesture: 'stage:playGesture',
  cuesList: 'cues:list',
  cuesLoad: 'cues:load',
  cuesSave: 'cues:save',
  cuesDelete: 'cues:delete',
  cuesImport: 'cues:import',
  cuesExport: 'cues:export',
  cuesPrecache: 'cues:precache',
  displaysList: 'displays:list',
  ttsVoices: 'tts:voices',
  ttsStatus: 'tts:status',
  ttsCheck: 'tts:check',
  ttsClearCache: 'tts:clearCache',
  openAssetsFolder: 'app:openAssets',
  appInfo: 'app:info',
  stageState: 'stage:getState',
  characterInfo: 'stage:characterInfo',
  reloadCharacter: 'stage:reloadCharacter',
  // AI 휴먼 영상
  videoProviders: 'video:providers',
  videoStatus: 'video:status',
  /** Control → 세션 연결/끊기 요청 */
  videoConnect: 'video:connect',
  videoDisconnect: 'video:disconnect',
  /** Stage → 세션 토큰 발급 (API 키는 Main 에서만 사용) */
  videoStartSession: 'video:startSession',
  videoStopSession: 'video:stopSession',
  videoRenderIdle: 'video:renderIdle',
  videoClearCache: 'video:clearCache',
  videoIdleClip: 'video:idleClip',
  /** 다음 큐 영상을 Stage 에 미리 열어 두기 */
  videoPreloadCue: 'video:preloadCue',
} as const;

/** Main → Control */
export const ToControl = {
  state: 'state:update',
  preview: 'stage:preview',
  cacheProgress: 'cues:cacheProgress',
  toast: 'toast',
  ttsStatus: 'tts:statusUpdate',
  settings: 'settings:changed',
  characterInfo: 'stage:characterInfoUpdate',
  videoStatus: 'video:statusUpdate',
} as const;

/** Main → Stage */
export const ToStage = {
  chunk: 'stage:chunk',
  utteranceBegin: 'stage:utteranceBegin',
  stop: 'stage:stop',
  pause: 'stage:pause',
  resume: 'stage:resume',
  settings: 'stage:settings',
  emotion: 'stage:emotion',
  gesture: 'stage:gesture',
  reloadCharacter: 'stage:reload',
  /** 미리 렌더링된 큐 영상 재생 */
  clip: 'stage:clip',
  /** 스트리밍 세션 연결/끊기 */
  videoSession: 'stage:videoSession',
  /** 대기 루프 영상이 바뀜 */
  idleClip: 'stage:idleClip',
  preloadClip: 'stage:preloadClip',
} as const;

/** Stage → Main (send) */
export const FromStage = {
  event: 'stage:event',
  preview: 'stage:previewFrame',
  ready: 'stage:ready',
  characterInfo: 'stage:characterInfo',
  videoStatus: 'stage:videoStatus',
} as const;

export type StageEvent =
  | { type: 'utteranceStart'; utteranceId: string }
  | { type: 'chunkStart'; utteranceId: string; index: number; total: number; text: string }
  | { type: 'progress'; utteranceId: string; index: number; total: number; chunkProgress: number }
  | { type: 'chunkEnd'; utteranceId: string; index: number }
  | { type: 'utteranceEnd'; utteranceId: string; stopped: boolean }
  | { type: 'waiting'; utteranceId: string; index: number }
  | { type: 'paused' }
  | { type: 'resumed' }
  | { type: 'error'; message: string };

export const ALL_INVOKE = Object.values(Invoke);
export const ALL_TO_RENDERER = [...Object.values(ToControl), ...Object.values(ToStage)];
export const ALL_FROM_STAGE = Object.values(FromStage);
