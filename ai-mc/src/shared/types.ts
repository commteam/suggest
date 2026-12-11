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

export interface Settings {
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
  | 'anthropicKey';

export const SECRET_LABELS: Record<SecretName, string> = {
  azureKey: 'Azure Speech 키',
  elevenKey: 'ElevenLabs API 키',
  googleKey: 'Google Cloud API 키',
  clovaId: 'CLOVA Client ID',
  clovaSecret: 'CLOVA Client Secret',
  anthropicKey: 'Claude(Anthropic) API 키',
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
}

export interface VoiceOption {
  id: string;
  label: string;
}
