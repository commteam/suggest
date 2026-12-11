// AI 휴먼 영상 백엔드의 Main 쪽 관리자: 공급자 선택, 큐 영상 사전 렌더링/캐시, 대기 루프, 스트리밍 세션 토큰.

import { ToControl, ToStage } from '@shared/ipc';
import type {
  ClipSource,
  CueItem,
  Settings,
  StreamSessionInfo,
  VideoProviderId,
  VideoProviderInfo,
  VideoStatus,
} from '@shared/types';
import { silentWav } from './audio';
import { VideoCache } from './cache';
import { HeyGenProvider } from './heygen';
import { mockClips, MockVideoProvider } from './mock';
import type { MotionSpec } from './motion';
import { plannedProviders } from './stubs';
import { VideoConfigError, VideoNetworkError, type SecretGetter, type VideoProvider } from './types';

interface Deps {
  settings: () => Settings;
  secrets: SecretGetter;
  cacheDir: string;
  toStage: (channel: string, payload?: unknown) => void;
  toControl: (channel: string, payload?: unknown) => void;
}

export interface CueRenderInput {
  audio: Buffer;
  mime: string;
  durationMs: number;
  motion: MotionSpec;
}

const IDLE_SECONDS = 10;

export class VideoManager {
  readonly providers: Record<VideoProviderId, VideoProvider>;
  readonly cache: VideoCache;
  private status: VideoStatus;
  private idle: ClipSource | null = null;
  private idleJob: Promise<ClipSource | null> | null = null;
  private sessions = new Map<string, VideoProviderId>();

  constructor(private deps: Deps) {
    const list: VideoProvider[] = [new MockVideoProvider(), new HeyGenProvider(deps.secrets), ...plannedProviders(deps.secrets)];
    this.providers = Object.fromEntries(list.map((p) => [p.id, p])) as Record<VideoProviderId, VideoProvider>;
    this.cache = new VideoCache(deps.cacheDir);
    const s = deps.settings();
    this.status = { backend: s.avatarBackend, provider: s.video.provider, stream: 'off', message: '', idleReady: false, sessionStartedAt: null };
  }

  private get s(): Settings {
    return this.deps.settings();
  }

  provider(): VideoProvider {
    return this.providers[this.s.video.provider] ?? this.providers.mock;
  }

  providersInfo(): VideoProviderInfo[] {
    return Object.values(this.providers).map((p) => p.info(this.s.video));
  }

  canRender(): boolean {
    const p = this.provider();
    return !!p.render && p.info(this.s.video).render;
  }

  getStatus(): VideoStatus {
    return this.status;
  }

  setStatus(patch: Partial<VideoStatus>): void {
    const s = this.s;
    this.status = { ...this.status, backend: s.avatarBackend, provider: s.video.provider, ...patch };
    this.deps.toControl(ToControl.videoStatus, this.status);
  }

  streamReady(): boolean {
    return this.status.stream === 'connected';
  }

  // ------------------------------------------------------------ 큐 영상

  cueKey(item: CueItem, voiceSig: string): string {
    return this.cache.key(['cue', this.provider().renderKey(this.s.video), voiceSig, item.text, item.emotion, item.gesture]);
  }

  clipForCue(item: CueItem, voiceSig: string): Promise<ClipSource | null> {
    return this.cache.get(this.cueKey(item, voiceSig));
  }

  async renderCue(item: CueItem, voiceSig: string, input: CueRenderInput, onProgress: (d: string) => void, signal?: AbortSignal): Promise<ClipSource> {
    const p = this.provider();
    if (!p.render) throw new VideoConfigError(`${p.info(this.s.video).label}: 사전 렌더링을 지원하지 않습니다.`);
    const key = this.cueKey(item, voiceSig);
    const hit = await this.cache.get(key);
    if (hit) return hit;
    const clip = await p.render(
      { kind: 'cue', key, dir: this.cache.dir, text: item.text, audio: input.audio, audioMime: input.mime, durationMs: input.durationMs, motion: input.motion, settings: this.s.video, onProgress },
      signal,
    );
    await this.cache.put(key, clip);
    return clip;
  }

  // ------------------------------------------------------------ 대기 루프

  private idleKey(): string {
    return this.cache.key(['idle', this.provider().renderKey(this.s.video)]);
  }

  /** 현재 공급자의 대기 루프 영상 (없으면 null). 목업은 샘플 루프를 바로 쓴다. */
  async idleClip(): Promise<ClipSource | null> {
    if (this.s.video.provider === 'mock') this.idle = mockClips(this.s.video).idle;
    else this.idle = await this.cache.get(this.idleKey());
    this.setStatus({ idleReady: !!this.idle });
    return this.idle;
  }

  /** 무음 음성으로 대기 루프 영상을 생성해 캐시 (HeyGen: 크레딧 사용) */
  renderIdle(force = false): Promise<ClipSource | null> {
    if (this.idleJob) return this.idleJob;
    this.idleJob = (async () => {
      try {
        if (!force) {
          const c = await this.idleClip();
          if (c) return c;
        }
        const p = this.provider();
        if (!p.render || !p.info(this.s.video).render) throw new VideoConfigError('이 공급자는 대기 영상 생성을 지원하지 않거나 설정이 끝나지 않았습니다.');
        const audio = silentWav(IDLE_SECONDS * 1000);
        const key = this.idleKey();
        this.setStatus({ message: '대기 루프 영상 생성 중…' });
        const clip = await p.render({
          kind: 'idle',
          key,
          dir: this.cache.dir,
          text: '',
          audio,
          audioMime: 'audio/wav',
          durationMs: IDLE_SECONDS * 1000,
          motion: { emotions: ['neutral'], gestures: [] },
          settings: this.s.video,
          onProgress: (d) => this.setStatus({ message: `대기 영상: ${d}` }),
        });
        const loop = { ...clip, loop: true };
        await this.cache.put(key, loop);
        this.idle = loop;
        this.setStatus({ idleReady: true, message: '대기 루프 영상 준비됨' });
        this.deps.toStage(ToStage.idleClip, loop);
        return loop;
      } finally {
        this.idleJob = null;
      }
    })();
    return this.idleJob;
  }

  // ------------------------------------------------------------ 스트리밍 세션

  connect(): void {
    this.deps.toStage(ToStage.videoSession, 'connect');
  }

  disconnect(): void {
    this.deps.toStage(ToStage.videoSession, 'disconnect');
  }

  /** Stage 의 요청으로 세션을 연다. API 키는 여기서만 쓰고 Stage 에는 세션 토큰만 넘긴다. */
  async startSession(): Promise<StreamSessionInfo> {
    const p = this.provider();
    if (!p.startSession || !p.info(this.s.video).streaming) {
      this.setStatus({ stream: 'unsupported', message: p.info(this.s.video).reason ?? '이 공급자는 실시간 세션을 지원하지 않습니다.' });
      throw new VideoConfigError(this.status.message);
    }
    this.setStatus({ stream: 'connecting', message: '세션 여는 중…' });
    try {
      const info = await p.startSession(this.s.video);
      this.sessions.set(info.sessionId, p.id);
      return info;
    } catch (err) {
      const offline = err instanceof VideoNetworkError;
      this.setStatus({ stream: offline ? 'offline' : 'error', message: (err as Error).message });
      throw err;
    }
  }

  async stopSession(sessionId: string): Promise<void> {
    const pid = this.sessions.get(sessionId);
    this.sessions.delete(sessionId);
    if (pid) await this.providers[pid].stopSession?.(sessionId);
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((id) => this.stopSession(id)));
  }

  clearCache(): Promise<number> {
    this.idle = null;
    return this.cache.clear();
  }
}
