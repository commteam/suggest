// AI 휴먼 영상 백엔드
//  - 실시간 입력: 스트리밍 세션(LiveAvatar / 목업)에 문장 음성을 보내 그대로 읽게 한다.
//  - 큐시트: 미리 렌더링해 둔 로컬 영상을 즉시 재생 (네트워크 불필요).
//  - 대기: 대기 루프 영상 또는 스트리밍 세션의 대기 동작. 발화 ↔ 대기는 크로스페이드로 잇는다.
//  - 그린스크린 영상은 WebGL 크로마키로 배경을 투명하게 만든다.

import { FromStage, Invoke } from '@shared/ipc';
import type {
  ClipRequest,
  ClipSource,
  Emotion,
  GestureId,
  Settings,
  SpeechChunk,
  StreamConnection,
  StreamSessionInfo,
  VideoStatus,
} from '@shared/types';
import type { AvatarBackend, SendStageEvent } from '../backends/types';
import { Compositor } from './compositor';
import { LiveAvatarSession, MockStreamSession, type StreamSession } from './sessions';

type LayerId = 'idle' | 'stream' | 'clip';
const LAYERS: LayerId[] = ['idle', 'stream', 'clip'];

interface Utt {
  id: string;
  kind: 'stream' | 'clip';
  text: string;
  total: number;
  clip?: ClipSource;
  chunks: SpeechChunk[];
  fed: number;
  feeding: Promise<void>;
  /** 문장별 시작 시각(ms, 발화 시작 기준)과 길이 */
  offsets: number[];
  durations: number[];
  started: boolean;
  startedAt: number;
  pausedAt: number;
  pausedMs: number;
  index: number;
  lastProgress: number;
  ended: boolean;
}

function makeVideo(): HTMLVideoElement {
  const v = document.createElement('video');
  v.playsInline = true;
  v.crossOrigin = 'anonymous';
  v.preload = 'auto';
  return v;
}

/** 큐 영상 1개 (+ 목업의 별도 음성). 미리 열어 두면 클릭 즉시 재생된다. */
class ClipPlayer {
  readonly video = makeVideo();
  readonly audio: HTMLAudioElement | null;
  readonly ready: Promise<boolean>;

  constructor(
    readonly clip: ClipSource,
    onEnded: (p: ClipPlayer) => void,
    onError: (p: ClipPlayer, what: string) => void,
  ) {
    const v = this.video;
    v.loop = clip.loop;
    v.muted = !!clip.audio;
    v.src = clip.video;
    v.load();
    const waits = [once(v, 'canplay')];
    this.audio = clip.audio ? new Audio() : null;
    if (this.audio) {
      this.audio.preload = 'auto';
      this.audio.src = clip.audio!;
      this.audio.load();
      waits.push(once(this.audio, 'canplay'));
      this.audio.addEventListener('ended', () => onEnded(this));
      this.audio.addEventListener('error', () => onError(this, '큐 음성'));
    } else v.addEventListener('ended', () => onEnded(this));
    v.addEventListener('error', () => onError(this, '큐 영상'));
    this.ready = Promise.race([Promise.all(waits).then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 5000))]);
  }

  static key(c: ClipSource): string {
    return `${c.video}|${c.audio ?? ''}`;
  }

  /** 소리를 내는 요소 (진행률·끝 판단 기준) */
  get media(): HTMLMediaElement {
    return this.audio ?? this.video;
  }

  setVolume(v: number): void {
    this.video.volume = v;
    if (this.audio) this.audio.volume = v;
  }

  setSink(id: string): void {
    for (const el of [this.video, this.audio] as (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> })[]) void el?.setSinkId?.(id).catch(() => undefined);
  }

  async play(): Promise<void> {
    await Promise.all([this.video.play(), this.audio?.play()]);
  }

  pause(): void {
    this.video.pause();
    this.audio?.pause();
  }

  dispose(): void {
    this.pause();
    this.video.removeAttribute('src');
    this.video.load();
    if (this.audio) {
      this.audio.removeAttribute('src');
      this.audio.load();
    }
  }
}

const PRELOAD_MAX = 3;

export class VideoBackend implements AvatarBackend {
  readonly id = 'video' as const;
  private comp: Compositor;
  private s!: Settings;
  private idleVideo = makeVideo();
  private idleClip: ClipSource | null = null;
  /** 재생 중(또는 페이드아웃 중)인 큐 영상 */
  private player: ClipPlayer | null = null;
  /** 미리 열어 둔 큐 영상 (다음 큐) */
  private preloaded = new Map<string, ClipPlayer>();
  private session: StreamSession | null = null;
  private connecting = false;
  private queue: Utt[] = [];
  private current: Utt | null = null;
  private paused = false;
  private alphas: Record<LayerId, number> = { idle: 0, stream: 0, clip: 0 };
  private target: LayerId | 'none' = 'none';
  private decodeCtx = new AudioContext();
  /** 페이드아웃 중인 큐 영상의 투명 여부 */
  private lastClipAlpha = false;
  private badge: HTMLImageElement;
  private status: Pick<VideoStatus, 'stream' | 'message' | 'sessionStartedAt'> = { stream: 'off', message: '', sessionStartedAt: null };

  constructor(
    readonly canvas: HTMLCanvasElement,
    private send: SendStageEvent,
  ) {
    this.comp = new Compositor(canvas);
    this.idleVideo.loop = true;
    this.idleVideo.muted = true;
    this.badge = document.createElement('img');
    this.badge.id = 'badge-overlay';
    this.badge.alt = '';
    this.badge.style.cssText = 'position:fixed;transform:translate(-50%,-50%);pointer-events:none;display:none;';
    this.badge.addEventListener('error', () => {
      if (this.s?.badgeOverlay.enabled)
        this.send({ type: 'error', message: 'CI 배지 파일(assets/ci/ajou_ci.png)을 찾을 수 없습니다. 에셋 폴더의 ci 폴더에 공식 파일을 넣어 주세요.' });
    });
    document.body.appendChild(this.badge);
    (window as unknown as { __mcStage: unknown }).__mcStage = { backend: 'video', video: this, info: { backend: 'video' } };
  }

  async init(s: Settings): Promise<void> {
    this.applySettings(s);
    const clip = await window.mc?.invoke<ClipSource | null>(Invoke.videoIdleClip).catch(() => null);
    this.setIdleClip(clip ?? null);
  }

  applySettings(s: Settings): void {
    this.s = s;
    this.comp.setBackground(s);
    const vol = s.tts.volume / 100;
    this.session?.setVolume(vol);
    for (const p of [this.player, ...this.preloaded.values()]) {
      p?.setVolume(vol);
      p?.setSink(this.sink());
    }
    void this.session?.setOutputDevice(s.audioOutputDeviceId);
    const b = s.badgeOverlay;
    // 켤 때만 불러온다 (공식 CI 파일을 그대로 사용, 변형 없음)
    if (b.enabled && !this.badge.getAttribute('src')) this.badge.src = 'mcasset://assets/ci/ajou_ci.png';
    this.badge.style.display = b.enabled ? 'block' : 'none';
    this.badge.style.left = `${b.x * 100}vw`;
    this.badge.style.top = `${b.y * 100}vh`;
    this.badge.style.width = `${b.size * 100}vh`;
    this.badge.style.opacity = String(b.opacity);
  }

  private sink(): string {
    return this.s.audioOutputDeviceId === 'default' ? '' : this.s.audioOutputDeviceId;
  }

  private makePlayer(clip: ClipSource): ClipPlayer {
    const p = new ClipPlayer(
      clip,
      (pl) => {
        if (this.player === pl && this.current?.kind === 'clip') this.finish(this.current, false);
      },
      (pl, what) => {
        if (this.player === pl && this.current?.kind === 'clip') {
          this.send({ type: 'error', message: `${what} 재생 실패 (캐시 파일 확인 필요)` });
          this.finish(this.current, true);
        }
      },
    );
    p.setVolume(this.s.tts.volume / 100);
    p.setSink(this.sink());
    return p;
  }

  /** 다음 큐 영상을 미리 열어 둔다 (클릭 즉시 재생) */
  preloadClip(clip: ClipSource | null): void {
    if (!clip) return;
    const key = ClipPlayer.key(clip);
    if (this.preloaded.has(key) || (this.player && ClipPlayer.key(this.player.clip) === key && this.current?.kind === 'clip')) return;
    this.preloaded.set(key, this.makePlayer(clip));
    while (this.preloaded.size > PRELOAD_MAX) {
      const [k, old] = this.preloaded.entries().next().value as [string, ClipPlayer];
      this.preloaded.delete(k);
      old.dispose();
    }
  }

  setIdleClip(c: ClipSource | null): void {
    this.idleClip = c;
    if (!c) {
      this.idleVideo.removeAttribute('src');
      this.idleVideo.load();
      return;
    }
    if (this.idleVideo.src !== c.video) {
      this.idleVideo.src = c.video;
      void this.idleVideo.play().catch(() => undefined);
    }
  }

  // ------------------------------------------------------------ 세션

  private report(patch: Partial<typeof this.status>): void {
    this.status = { ...this.status, ...patch };
    window.mc?.send(FromStage.videoStatus, this.status);
  }

  videoSession(action: 'connect' | 'disconnect'): void {
    if (action === 'disconnect') void this.closeSession('off', '');
    else void this.openSession();
  }

  private async openSession(): Promise<void> {
    if (this.session || this.connecting) return;
    this.connecting = true;
    this.report({ stream: 'connecting', message: '세션 여는 중…' });
    let session: StreamSession | null = null;
    try {
      const info = await window.mc!.invoke<StreamSessionInfo>(Invoke.videoStartSession);
      const events = {
        started: (id: string) => this.onStarted(id),
        ended: (id: string, interrupted: boolean) => {
          const u = this.current;
          if (u && u.id === id) this.finish(u, interrupted);
        },
        error: (message: string) => this.send({ type: 'error', message }),
        closed: (reason: string) => void this.closeSession(navigator.onLine ? 'error' : 'offline', reason),
      };
      session = info.kind === 'mock' ? new MockStreamSession(info.sessionId, info.idle, info.talk, events) : new LiveAvatarSession(info, events);
      await session.connect();
      this.session = session;
      session.setVolume(this.s.tts.volume / 100);
      void session.setOutputDevice(this.s.audioOutputDeviceId);
      this.report({ stream: 'connected', message: info.kind === 'mock' ? '목업 세션 연결됨' : 'LiveAvatar 연결됨', sessionStartedAt: Date.now() });
    } catch (err) {
      const msg = (err as Error).message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
      if (session) {
        await session.close().catch(() => undefined);
        void window.mc?.invoke(Invoke.videoStopSession, session.id);
      }
      this.report({ stream: /네트워크|network|offline/i.test(msg) || !navigator.onLine ? 'offline' : 'error', message: msg, sessionStartedAt: null });
    } finally {
      this.connecting = false;
    }
  }

  private async closeSession(state: StreamConnection, message: string): Promise<void> {
    const s = this.session;
    this.session = null;
    if (this.current?.kind === 'stream') this.finish(this.current, true);
    this.report({ stream: state, message, sessionStartedAt: null });
    if (s) {
      await s.close().catch(() => undefined);
      this.comp.forget(s.video);
      void window.mc?.invoke(Invoke.videoStopSession, s.id);
    }
  }

  // ------------------------------------------------------------ 발화 대기열

  private newUtt(id: string, kind: Utt['kind'], text: string, total: number, clip?: ClipSource): Utt {
    return { id, kind, text, total, clip, chunks: [], fed: 0, feeding: Promise.resolve(), offsets: [], durations: [], started: false, startedAt: 0, pausedAt: 0, pausedMs: 0, index: -1, lastProgress: 0, ended: false };
  }

  begin(utteranceId: string, total: number, text: string): void {
    this.queue.push(this.newUtt(utteranceId, 'stream', text, total));
    this.next();
  }

  addChunk(c: SpeechChunk): void {
    const u = this.current?.id === c.utteranceId ? this.current : this.queue.find((x) => x.id === c.utteranceId);
    if (!u) return;
    u.chunks[c.index] = c;
    if (u === this.current) this.feed(u);
  }

  playClip(req: ClipRequest): void {
    this.queue.push(this.newUtt(req.utteranceId, 'clip', req.text, 1, req.clip));
    this.next();
  }

  private next(): void {
    if (this.current || !this.queue.length) return;
    const u = this.queue.shift()!;
    this.current = u;
    if (u.kind === 'clip') void this.startClip(u);
    else this.startStream(u);
  }

  // ----- 큐 영상

  private async startClip(u: Utt): Promise<void> {
    const clip = u.clip!;
    const key = ClipPlayer.key(clip);
    let p = this.preloaded.get(key);
    this.preloaded.delete(key);
    if (!p) p = this.makePlayer(clip);
    // 이전 큐 영상 정리 (같은 파일을 다시 재생하면 처음부터)
    const old = this.player;
    if (old && old !== p) {
      old.dispose();
      this.comp.forget(old.video);
    }
    this.player = p;
    this.lastClipAlpha = clip.alpha;
    if (p.media.currentTime > 0) {
      p.video.currentTime = 0;
      if (p.audio) p.audio.currentTime = 0;
    }
    const ok = await p.ready;
    if (this.current !== u) return;
    if (!ok) {
      this.send({ type: 'error', message: '큐 영상을 열 수 없습니다.' });
      this.finish(u, true);
      return;
    }
    await p.play().catch((e) => this.send({ type: 'error', message: `재생 실패: ${(e as Error).message}` }));
    if (this.current !== u) return;
    u.started = true;
    u.startedAt = performance.now();
    u.index = 0;
    this.send({ type: 'utteranceStart', utteranceId: u.id });
    this.send({ type: 'chunkStart', utteranceId: u.id, index: 0, total: 1, text: u.text });
  }

  // ----- 실시간 스트리밍

  private startStream(u: Utt): void {
    if (!this.session) {
      this.send({ type: 'error', message: '실시간 입력 불가: AI 휴먼 세션이 연결되어 있지 않습니다.' });
      this.finish(u, true);
      return;
    }
    this.session.beginUtterance(u.id);
    this.send({ type: 'waiting', utteranceId: u.id, index: 0 });
    this.feed(u);
  }

  /** 도착한 문장 음성을 순서대로 디코드해 세션에 보낸다 */
  private feed(u: Utt): void {
    while (u.chunks[u.fed]) {
      const c = u.chunks[u.fed];
      const i = u.fed++;
      u.feeding = u.feeding.then(async () => {
        const session = this.session;
        if (this.current !== u || !session) return;
        const pause = i > 0 ? (u.chunks[i - 1]?.pauseAfterMs ?? 0) + c.pauseBeforeMs : 0;
        let dur = 0;
        if (c.audio) {
          try {
            const buf = await this.decodeCtx.decodeAudioData(c.audio.slice(0));
            dur = buf.duration * 1000;
            await session.appendAudio(u.id, buf, pause);
          } catch (err) {
            this.send({ type: 'error', message: `음성 처리 실패: ${(err as Error).message}` });
          }
        }
        u.offsets[i] = i === 0 ? 0 : u.offsets[i - 1] + u.durations[i - 1] + pause;
        u.durations[i] = dur;
        if (i === u.total - 1) {
          if (u.durations.every((d) => !d)) {
            // 음성이 하나도 없으면 바로 끝
            this.finish(u, true);
            return;
          }
          session.endUtterance(u.id);
        }
      });
    }
  }

  private onStarted(id: string): void {
    const u = this.current;
    if (!u || u.id !== id || u.started) return;
    u.started = true;
    u.startedAt = performance.now();
    this.send({ type: 'utteranceStart', utteranceId: u.id });
  }

  private finish(u: Utt, stopped: boolean): void {
    if (u.ended) return;
    u.ended = true;
    if (u.started && u.index >= 0) this.send({ type: 'chunkEnd', utteranceId: u.id, index: u.index });
    // 큐 영상은 마지막 프레임을 남겨 둔 채 대기 영상으로 크로스페이드
    if (u.kind === 'clip') this.player?.pause();
    if (this.current === u) this.current = null;
    this.paused = false;
    this.send({ type: 'utteranceEnd', utteranceId: u.id, stopped });
    this.next();
  }

  stop(): void {
    const pending = this.queue;
    this.queue = [];
    for (const u of pending) this.send({ type: 'utteranceEnd', utteranceId: u.id, stopped: true });
    const u = this.current;
    if (!u) return;
    if (u.kind === 'stream') this.session?.interrupt();
    this.finish(u, true);
  }

  pause(): void {
    const u = this.current;
    if (!u || this.paused) return;
    if (u.kind === 'clip') this.player?.pause();
    else if (this.session && !this.session.pause()) {
      this.send({ type: 'error', message: '실시간 스트리밍 발화는 일시정지할 수 없어 중지했습니다.' });
      return;
    }
    this.paused = true;
    u.pausedAt = performance.now();
    this.send({ type: 'paused' });
  }

  resume(): void {
    const u = this.current;
    if (!u || !this.paused) return;
    if (u.kind === 'clip') void this.player?.play().catch(() => undefined);
    else this.session?.resume();
    u.pausedMs += performance.now() - u.pausedAt;
    this.paused = false;
    this.send({ type: 'resumed' });
  }

  /** 서비스가 실시간 제스처/감정 지정을 지원하지 않으므로 무시 (사전 렌더링 시 motion_prompt 로 반영) */
  setEmotion(_e: Emotion): void {}
  playGesture(_g: GestureId): void {}

  async reload(): Promise<void> {
    const clip = await window.mc?.invoke<ClipSource | null>(Invoke.videoIdleClip).catch(() => null);
    this.setIdleClip(clip ?? null);
  }

  // ------------------------------------------------------------ 프레임

  private chromaFor(alphaSource: boolean): boolean {
    const m = this.s.video.chroma.mode;
    return m === 'on' || (m === 'auto' && !alphaSource);
  }

  private pickTarget(): LayerId | 'none' {
    const u = this.current;
    const streamOk = !!this.session && this.session.video.readyState >= 2;
    const idleOk = !!this.idleClip && this.idleVideo.readyState >= 2;
    if (u?.kind === 'clip' && u.started) return 'clip';
    if (u?.kind === 'stream' && u.started && streamOk) return 'stream';
    if (this.s.video.idleSource === 'stream' && streamOk) return 'stream';
    if (idleOk) return 'idle';
    return streamOk ? 'stream' : 'none';
  }

  frame(dt: number): void {
    this.tickTimeline();
    this.target = this.pickTarget();
    const step = dt / Math.max(0.01, this.s.video.crossfadeMs / 1000);
    for (const k of LAYERS) {
      const goal = k === this.target ? 1 : 0;
      const a = this.alphas[k];
      this.alphas[k] = goal > a ? Math.min(goal, a + step) : Math.max(goal, a - step);
    }
    const layers = [];
    if (this.alphas.idle > 0 && this.idleClip) layers.push({ source: this.idleVideo, alpha: this.alphas.idle, chroma: this.chromaFor(this.idleClip.alpha) });
    if (this.alphas.stream > 0 && this.session) layers.push({ source: this.session.video, alpha: this.alphas.stream, chroma: this.chromaFor(this.session.alpha) });
    if (this.alphas.clip > 0 && this.player) layers.push({ source: this.player.video, alpha: this.alphas.clip, chroma: this.chromaFor(this.lastClipAlpha) });
    this.comp.draw(layers, this.s.video.fit, this.s.video.chroma, this.s.character.mirror);
  }

  /** 문장 경계/진행률 이벤트 (컨트롤 패널 상태 표시용) */
  private tickTimeline(): void {
    const u = this.current;
    if (!u || !u.started || this.paused || u.ended) return;
    const now = performance.now();
    if (u.kind === 'clip') {
      const media = this.player?.media;
      const d = media?.duration ?? NaN;
      if (now - u.lastProgress > 150 && Number.isFinite(d) && d > 0) {
        u.lastProgress = now;
        this.send({ type: 'progress', utteranceId: u.id, index: 0, total: 1, chunkProgress: Math.min(1, media!.currentTime / d) });
      }
      return;
    }
    const el = now - u.startedAt - u.pausedMs;
    let idx = 0;
    for (let i = 0; i < u.offsets.length; i++) if (u.offsets[i] !== undefined && el >= u.offsets[i]) idx = i;
    if (idx !== u.index) {
      if (u.index >= 0) this.send({ type: 'chunkEnd', utteranceId: u.id, index: u.index });
      u.index = idx;
      this.send({ type: 'chunkStart', utteranceId: u.id, index: idx, total: u.total, text: u.chunks[idx]?.text ?? '' });
    }
    if (now - u.lastProgress > 150) {
      u.lastProgress = now;
      const d = u.durations[idx] || 1;
      this.send({ type: 'progress', utteranceId: u.id, index: idx, total: u.total, chunkProgress: Math.min(1, Math.max(0, (el - (u.offsets[idx] ?? 0)) / d)) });
    }
  }

  resize(): void {
    this.comp.resize();
  }

  debug(): Record<string, unknown> {
    return {
      backend: 'video',
      target: this.target,
      alphas: { ...this.alphas },
      current: this.current ? { id: this.current.id, kind: this.current.kind, started: this.current.started, index: this.current.index } : null,
      queue: this.queue.length,
      session: this.session ? { kind: this.session.kind, ready: this.session.video.readyState, src: this.session.video.currentSrc } : null,
      status: this.status,
      idle: this.idleClip?.video ?? null,
      clipSrc: this.player?.video.currentSrc ?? '',
      preloaded: [...this.preloaded.keys()],
    };
  }
}

function once(el: HTMLMediaElement, ev: string): Promise<void> {
  return new Promise((res) => {
    if (ev === 'canplay' && el.readyState >= 3) return res();
    el.addEventListener(ev, () => res(), { once: true });
  });
}
