// 프로세스(main / stage / control)가 함께 쓰는 공통 타입

export const EMOTIONS = ['neutral', 'bright', 'serious', 'grateful', 'surprised'] as const;
export type Emotion = (typeof EMOTIONS)[number];

export const EMOTION_LABELS: Record<Emotion, string> = {
  neutral: '기본',
  bright: '밝음',
  serious: '진지',
  grateful: '감사',
  surprised: '놀람',
};

export const GESTURES = [
  'bow_light',
  'bow_formal',
  'welcome',
  'introduce',
  'beat',
  'applause',
  'thanks',
  'enumerate',
  'closing',
] as const;
export type GestureId = (typeof GESTURES)[number];

export const GESTURE_LABELS: Record<GestureId, string> = {
  bow_light: '가벼운 목례',
  bow_formal: '정중한 인사',
  welcome: '환영',
  introduce: '소개',
  beat: '강조',
  applause: '박수 유도',
  thanks: '감사',
  enumerate: '열거',
  closing: '마무리',
};

/** 문장 안의 특정 글자 위치에서 시작하는 제스처 */
export interface GestureCue {
  gesture: GestureId;
  /** 정리된(태그 제거) 문장 텍스트 기준 글자 위치 */
  charIndex: number;
  side?: 'left' | 'right';
  /** 수동 태그로 지정된 경우 */
  manual?: boolean;
}

export interface EmphasisCue {
  charIndex: number;
  length: number;
}

/** 발화 계획의 한 덩어리(대개 한 문장). TTS 합성·캐시 단위이기도 하다. */
export interface ChunkPlan {
  text: string;
  emotion: Emotion;
  gestures: GestureCue[];
  emphasis: EmphasisCue[];
  pauseBeforeMs: number;
  pauseAfterMs: number;
  /** 수동 태그 [emotion:...] 로 지정됐는지 */
  manualEmotion?: boolean;
}

export interface Viseme {
  /** 오디오 시작 기준 ms */
  t: number;
  /** Azure / SAPI viseme ID (0~21) */
  id: number;
}

export interface WordMark {
  t: number;
  dur: number;
  charIndex: number;
  length: number;
  text: string;
}

export type LipsyncMode = 'viseme' | 'amplitude';

/** Main → Stage 로 보내는 재생 단위 */
export interface SpeechChunk extends ChunkPlan {
  utteranceId: string;
  index: number;
  total: number;
  audio: ArrayBuffer | null;
  audioMime: string;
  visemes: Viseme[];
  words: WordMark[];
  durationMs: number;
  lipsync: LipsyncMode;
  fromCache: boolean;
  providerId: string;
}

export type TTSProviderId = 'azure' | 'sapi' | 'elevenlabs' | 'google' | 'clova' | 'mock';

export const TTS_PROVIDER_LABELS: Record<TTSProviderId, string> = {
  azure: 'Azure Speech (권장, viseme 지원)',
  sapi: 'Windows 내장 음성 (오프라인)',
  elevenlabs: 'ElevenLabs',
  google: 'Google Cloud TTS',
  clova: 'Naver CLOVA Voice',
  mock: '테스트용 가상 음성',
};

export interface TTSSettings {
  provider: TTSProviderId;
  /** 주 공급자가 네트워크 오류로 실패하면 쓸 공급자 (없으면 null) */
  fallbackProvider: TTSProviderId | null;
  azureRegion: string;
  azureVoice: string;
  sapiVoice: string;
  elevenVoiceId: string;
  elevenModel: string;
  googleVoice: string;
  clovaSpeaker: string;
  /** 말하기 속도 % (-50 ~ +100, 0 = 기본) */
  rate: number;
  /** 높낮이 % (-50 ~ +50) */
  pitch: number;
  /** 0 ~ 100 */
  volume: number;
}

export type BackgroundMode = 'transparent' | 'green' | 'blue' | 'custom';
export type QualityPreset = 'high' | 'medium' | 'low';

export interface CharacterTransform {
  /** 화면 기준 가로 위치 (-1 왼쪽 끝 ~ 1 오른쪽 끝) */
  x: number;
  /** 화면 기준 세로 위치 (-1 ~ 1) */
  y: number;
  scale: number;
  mirror: boolean;
  /** 몸 방향 (도) */
  rotationY: number;
}

export interface BadgeAdjust {
  /** 가슴 본 기준 오프셋 (m, 캐릭터 공간: +x 착용자 왼쪽, +y 위, +z 앞) */
  offset: [number, number, number];
  /** 회전 (도) */
  rotation: [number, number, number];
  /** 배지 가로 크기 (m) */
  size: number;
}

// ---------- 아바타 백엔드 ----------

/** 'video' = AI 휴먼 영상(기본), '3d' = 기존 Three.js 마네킹 */
export type AvatarBackendId = 'video' | '3d';

export const AVATAR_BACKEND_LABELS: Record<AvatarBackendId, string> = {
  video: 'AI 휴먼 영상 (실사)',
  '3d': '3D 캐릭터 (Three.js)',
};

export type VideoProviderId = 'mock' | 'heygen' | 'deepbrain' | 'tavus' | 'did';

export const VIDEO_PROVIDER_LABELS: Record<VideoProviderId, string> = {
  mock: '테스트용 목업 (로컬 샘플 영상)',
  heygen: 'HeyGen LiveAvatar + 영상 생성 API',
  deepbrain: 'DeepBrain AI (준비 중)',
  tavus: 'Tavus (준비 중)',
  did: 'D-ID (준비 중)',
};

export interface ChromaKeySettings {
  /** 'auto' = 투명 WebM 이면 끄고 그린스크린 영상이면 켠다 */
  mode: 'auto' | 'on' | 'off';
  /** 키 색상 (#rrggbb) */
  color: string;
  /** 허용 범위 0~1 (클수록 더 많은 색을 지움) */
  similarity: number;
  /** 가장자리 부드러움 0~1 */
  smoothness: number;
  /** 색 번짐 제거 강도 0~1 */
  spill: number;
}

export interface VideoAvatarSettings {
  provider: VideoProviderId;
  /** 실시간(스트리밍) 세션: LiveAvatar 아바타 ID */
  liveAvatarId: string;
  liveQuality: 'very_high' | 'high' | 'medium' | 'low';
  /** 무료 샌드박스 세션 (짧은 시간 제한, 테스트용) */
  liveSandbox: boolean;
  /** 앱 시작/백엔드 전환 시 스트리밍 세션 자동 연결 (연결 중에는 크레딧 차감) */
  autoConnect: boolean;
  /** 큐시트 사전 렌더링: HeyGen 영상 API 아바타 ID (LiveAvatar 와 별도 목록) */
  renderAvatarId: string;
  renderEngine: 'avatar_iv' | 'avatar_6' | 'avatar_v';
  /** webm = 투명 배경(아바타가 지원할 때), mp4 = 그린스크린 */
  renderFormat: 'webm' | 'mp4';
  /** mp4 렌더 시 배경색 */
  renderBackground: string;
  aspect: '9:16' | '16:9';
  /** 대기 화면: 스트리밍 세션의 대기 동작 / 미리 받은 대기 루프 영상 */
  idleSource: 'stream' | 'loop';
  /** 발화 ↔ 대기 크로스페이드 (ms) */
  crossfadeMs: number;
  /** 화면 안 위치 (x, y: -1~1), 배율 (1 = 화면 높이에 맞춤) */
  fit: { x: number; y: number; scale: number };
  chroma: ChromaKeySettings;
  /** 목업 공급자 전용: 네트워크 장애 흉내 */
  mockOffline: boolean;
}

/** AI 휴먼 영상 위에 얹는 2D CI 배지 (기본 끔) */
export interface BadgeOverlaySettings {
  enabled: boolean;
  /** 화면 기준 중심 위치 0~1 */
  x: number;
  y: number;
  /** 배지 가로 크기 (화면 높이 대비 비율) */
  size: number;
  opacity: number;
}

export interface Settings {
  avatarBackend: AvatarBackendId;
  video: VideoAvatarSettings;
  badgeOverlay: BadgeOverlaySettings;
  stageDisplayId: number | null;
  controlDisplayId: number | null;
  singleMonitorTest: boolean;
  clickThrough: boolean;
  background: BackgroundMode;
  customBackground: string;
  quality: QualityPreset;
  floorShadow: boolean;
  showFps: boolean;
  character: CharacterTransform;
  /** null 이면 character.config.json 값 사용 */
  badge: BadgeAdjust | null;
  tts: TTSSettings;
  audioOutputDeviceId: string;
  nlp: {
    claudeEnabled: boolean;
    claudeModel: string;
    /** 0(제스처 거의 없음) ~ 1(많음) */
    gestureDensity: number;
  };
  playback: {
    /** 말하는 중 새 대사: 'queue' 대기열 추가 / 'interrupt' 즉시 끊고 읽기 */
    whileSpeaking: 'queue' | 'interrupt';
  };
  lastCueSheetId: string | null;
}

export type SecretName =
  | 'azureKey'
  | 'elevenKey'
  | 'googleKey'
  | 'clovaId'
  | 'clovaSecret'
  | 'anthropicKey'
  | 'heygenKey'
  | 'liveAvatarKey'
  | 'deepbrainAppId'
  | 'deepbrainUserKey'
  | 'tavusKey'
  | 'didKey';

export const SECRET_LABELS: Record<SecretName, string> = {
  azureKey: 'Azure Speech 키',
  elevenKey: 'ElevenLabs API 키',
  googleKey: 'Google Cloud API 키',
  clovaId: 'CLOVA Client ID',
  clovaSecret: 'CLOVA Client Secret',
  anthropicKey: 'Claude(Anthropic) API 키',
  liveAvatarKey: 'HeyGen LiveAvatar API 키 (실시간)',
  heygenKey: 'HeyGen API 키 (영상 생성)',
  deepbrainAppId: 'DeepBrain AI App ID',
  deepbrainUserKey: 'DeepBrain AI User Key',
  tavusKey: 'Tavus API 키',
  didKey: 'D-ID API 키',
};

export type SecretStatus = Record<SecretName, boolean>;

// ---------- 큐시트 ----------

export type CacheStatus = 'none' | 'pending' | 'ready' | 'error';

/** Claude 태깅 결과 (큐시트에 저장해서 오프라인에서도 재사용) */
export interface SentenceAnalysis {
  sentence: string;
  emotion: Emotion;
  gesture: GestureId | 'none';
  emphasis_words: string[];
}

export interface CueItem {
  id: string;
  title: string;
  text: string;
  emotion: Emotion | '';
  gesture: GestureId | '';
  /** 이 항목만의 속도 (null 이면 전역 설정) */
  rate: number | null;
  analysis?: { textHash: string; sentences: SentenceAnalysis[] } | null;
  cacheStatus?: CacheStatus;
  cacheError?: string;
  /** AI 휴먼 영상 사전 렌더링 상태 */
  videoStatus?: CacheStatus;
  videoError?: string;
}

export interface CueSheet {
  id: string;
  name: string;
  items: CueItem[];
  updatedAt: number;
}

export interface CueSheetSummary {
  id: string;
  name: string;
  count: number;
  updatedAt: number;
}

// ---------- 재생 상태 ----------

export type SpeechStatus = 'idle' | 'preparing' | 'speaking' | 'paused';

export interface SpeechState {
  status: SpeechStatus;
  utteranceId: string | null;
  text: string;
  chunkText: string;
  chunkIndex: number;
  chunkTotal: number;
  /** 0 ~ 1 */
  progress: number;
  cueId: string | null;
  queueLength: number;
}

export type TTSConnection = 'unknown' | 'ok' | 'offline' | 'not-configured' | 'error';

export interface TTSStatus {
  provider: TTSProviderId;
  connection: TTSConnection;
  message: string;
  lastLatencyMs: number | null;
}

export interface CharacterInfo {
  source: 'glb' | 'placeholder';
  file: string | null;
  bonesFound: string[];
  bonesMissing: string[];
  morphsFound: string[];
  morphsMissing: string[];
  badge: 'image' | 'placeholder' | 'none';
  warnings: string[];
}

export interface DisplayInfo {
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  primary: boolean;
  scaleFactor: number;
}

export interface Toast {
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface SpeakRequest {
  text: string;
  mode?: 'queue' | 'interrupt';
  cueId?: string;
  sheetId?: string;
  overrides?: { emotion?: Emotion | ''; gesture?: GestureId | ''; rate?: number | null };
}

export interface PrecacheProgress {
  sheetId: string;
  itemId: string;
  status: CacheStatus;
  error?: string;
  /** 'audio' = 음성 캐시, 'video' = AI 휴먼 영상 렌더 */
  kind?: 'audio' | 'video';
  /** 렌더 진행 메시지 (예: "HeyGen 렌더링 중 1분 20초") */
  detail?: string;
}

// ---------- AI 휴먼 영상 (Main ↔ Stage) ----------

/** Stage 가 재생할 영상 하나 */
export interface ClipSource {
  /** mcasset:// URL */
  video: string;
  /** 영상과 별도로 재생할 음성 (목업: 샘플 루프 + TTS 음성) */
  audio?: string;
  /** 음성이 끝날 때까지 영상을 반복 */
  loop: boolean;
  /** 투명 배경 영상(WebM alpha)이면 true → 크로마키 자동 꺼짐 */
  alpha: boolean;
  durationMs: number;
}

export interface ClipRequest {
  utteranceId: string;
  text: string;
  clip: ClipSource;
}

/** 스트리밍 세션 접속 정보 (API 키는 Main 에만 있고 Stage 에는 세션 토큰만 전달) */
export type StreamSessionInfo =
  | { kind: 'mock'; sessionId: string; idle: ClipSource; talk: ClipSource }
  | { kind: 'liveavatar'; sessionId: string; livekitUrl: string; livekitToken: string; wsUrl: string; maxDurationSec: number | null };

export type StreamConnection = 'off' | 'connecting' | 'connected' | 'error' | 'offline' | 'unsupported';

export interface VideoStatus {
  backend: AvatarBackendId;
  provider: VideoProviderId;
  stream: StreamConnection;
  message: string;
  /** 대기 루프 영상 준비 여부 */
  idleReady: boolean;
  sessionStartedAt: number | null;
}

export interface VideoProviderInfo {
  id: VideoProviderId;
  label: string;
  configured: boolean;
  reason?: string;
  streaming: boolean;
  render: boolean;
  gestures: boolean;
  emotions: boolean;
  transparentWebm: boolean;
  notes: string[];
}

export interface VoiceOption {
  id: string;
  label: string;
}
