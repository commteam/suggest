// 아바타 백엔드 인터페이스. 컨트롤 패널·큐시트·단축키·IPC 는 그대로 두고 화면 표현만 바꾼다.
//  - ThreeBackend: 기존 Three.js 3D 캐릭터
//  - VideoBackend: AI 휴먼 영상 (스트리밍 세션 + 미리 렌더링한 큐 영상)

import type { StageEvent } from '@shared/ipc';
import type { AvatarBackendId, ClipRequest, ClipSource, Emotion, GestureId, Settings, SpeechChunk } from '@shared/types';

export type SendStageEvent = (ev: StageEvent) => void;

export interface AvatarBackend {
  readonly id: AvatarBackendId;
  /** 컨트롤 패널 미리보기로 복사할 캔버스 */
  readonly canvas: HTMLCanvasElement;
  init(settings: Settings): Promise<void>;
  applySettings(s: Settings): void;
  /** 실시간(문장 단위) 발화 */
  begin(utteranceId: string, total: number, text: string): void;
  addChunk(c: SpeechChunk): void;
  /** 미리 렌더링된 큐 영상 재생 (3D 는 지원 안 함) */
  playClip(req: ClipRequest): void;
  stop(): void;
  pause(): void;
  resume(): void;
  setEmotion(e: Emotion): void;
  playGesture(g: GestureId): void;
  reload(): Promise<void>;
  videoSession(action: 'connect' | 'disconnect'): void;
  setIdleClip(c: ClipSource | null): void;
  preloadClip(c: ClipSource | null): void;
  /** 매 프레임 */
  frame(dt: number): void;
  resize(): void;
  /** 테스트/진단용 */
  debug(): Record<string, unknown>;
}
