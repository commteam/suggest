// 실시간(스트리밍) AI 휴먼 세션. 공급자마다 하나씩 구현하고 VideoBackend 는 이 인터페이스만 쓴다.

import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import type { ClipSource, StreamSessionInfo } from '@shared/types';
import { bytesToBase64, floatToPcm16, LIVE_SAMPLE_RATE, resampleMono, splitPcm } from './pcm';

export interface SessionEvents {
  /** 발화가 실제로 화면/소리로 시작됨 */
  started(utteranceId: string): void;
  ended(utteranceId: string, interrupted: boolean): void;
  error(message: string): void;
  /** 연결이 끊김 (네트워크, 세션 만료 등) */
  closed(reason: string): void;
}

export interface StreamSession {
  readonly kind: StreamSessionInfo['kind'];
  readonly id: string;
  /** 화면에 그릴 영상 (대기 중에도 대기 동작이 나옴) */
  readonly video: HTMLVideoElement;
  /** 영상이 그린스크린이면 크로마키 필요 */
  readonly alpha: boolean;
  connect(): Promise<void>;
  /** 발화 시작: 이후 appendAudio 로 문장 음성이 순서대로 들어오고 마지막에 end 가 온다 */
  beginUtterance(id: string): void;
  appendAudio(id: string, buf: AudioBuffer, pauseBeforeMs: number): Promise<void>;
  endUtterance(id: string): void;
  interrupt(): void;
  pause(): boolean;
  resume(): void;
  setVolume(v: number): void;
  setOutputDevice(id: string): Promise<void>;
  close(): Promise<void>;
}

function makeVideo(): HTMLVideoElement {
  const v = document.createElement('video');
  v.playsInline = true;
  v.muted = true;
  v.crossOrigin = 'anonymous';
  return v;
}

// ------------------------------------------------------------ 목업

/** 샘플 루프 영상 + 실제 TTS 음성(WebAudio)으로 스트리밍 세션을 흉내 낸다 */
export class MockStreamSession implements StreamSession {
  readonly kind = 'mock' as const;
  readonly video = makeVideo();
  readonly alpha: boolean;
  private ctx: AudioContext;
  private gain: GainNode;
  private cursor = 0;
  private current: string | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private endTimer = 0;
  private startTimer = 0;
  private lastEnd = 0;

  constructor(
    readonly id: string,
    private idle: ClipSource,
    private talk: ClipSource,
    private ev: SessionEvents,
  ) {
    this.alpha = idle.alpha;
    this.video.loop = true;
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.gain = this.ctx.createGain();
    this.gain.connect(this.ctx.destination);
  }

  async connect(): Promise<void> {
    this.video.src = this.idle.video;
    await this.video.play().catch(() => undefined);
  }

  private show(clip: ClipSource): void {
    if (this.video.src === clip.video) return;
    this.video.src = clip.video;
    void this.video.play().catch(() => undefined);
  }

  beginUtterance(id: string): void {
    this.current = id;
    this.cursor = 0;
    this.lastEnd = 0;
  }

  async appendAudio(id: string, buf: AudioBuffer, pauseBeforeMs: number): Promise<void> {
    if (id !== this.current) return;
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
    const now = this.ctx.currentTime;
    if (!this.cursor) {
      this.cursor = now + 0.05;
      this.startTimer = window.setTimeout(() => {
        if (this.current === id) {
          this.show(this.talk);
          this.ev.started(id);
        }
      }, 50);
    } else this.cursor = Math.max(this.cursor + pauseBeforeMs / 1000, now);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.gain);
    src.start(this.cursor);
    this.sources.push(src);
    this.cursor += buf.duration;
    this.lastEnd = this.cursor;
  }

  endUtterance(id: string): void {
    if (id !== this.current) return;
    const wait = Math.max(0, (this.lastEnd - this.ctx.currentTime) * 1000);
    window.clearTimeout(this.endTimer);
    this.endTimer = window.setTimeout(() => {
      if (this.current !== id) return;
      this.current = null;
      this.sources = [];
      this.show(this.idle);
      this.ev.ended(id, false);
    }, wait + 80);
  }

  interrupt(): void {
    window.clearTimeout(this.endTimer);
    window.clearTimeout(this.startTimer);
    for (const s of this.sources) s.stop();
    this.sources = [];
    const id = this.current;
    this.current = null;
    this.show(this.idle);
    if (id) this.ev.ended(id, true);
  }

  pause(): boolean {
    void this.ctx.suspend();
    this.video.pause();
    return true;
  }

  resume(): void {
    void this.ctx.resume();
    void this.video.play().catch(() => undefined);
  }

  setVolume(v: number): void {
    this.gain.gain.value = v;
  }

  async setOutputDevice(id: string): Promise<void> {
    const c = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    await c.setSinkId?.(id === 'default' ? '' : id).catch(() => undefined);
  }

  async close(): Promise<void> {
    this.interrupt();
    this.video.pause();
    this.video.removeAttribute('src');
    await this.ctx.close().catch(() => undefined);
  }
}

// ------------------------------------------------------------ HeyGen LiveAvatar (LITE)

/**
 * LITE 모드: 우리가 만든 TTS 음성을 PCM16 24kHz 로 보내면 아바타가 그 음성에 입을 맞춰 말한다.
 * LLM 을 거치지 않으므로 입력한 문장을 그대로 읽는다. 영상·음성은 LiveKit 방으로 받는다.
 */
export class LiveAvatarSession implements StreamSession {
  readonly kind = 'liveavatar' as const;
  readonly video = makeVideo();
  readonly alpha = false;
  private audio = new Audio();
  private room = new Room({ adaptiveStream: false, dynacast: false });
  private ws: WebSocket | null = null;
  private keepAlive = 0;
  private current: string | null = null;
  /** 우리 발화 ID ↔ LiveAvatar 발화 UUID (첫 agent.speak 의 event_id 가 발화를 식별) */
  private uttUuid = '';
  private closedByUs = false;

  constructor(
    private info: Extract<StreamSessionInfo, { kind: 'liveavatar' }>,
    private ev: SessionEvents,
  ) {
    this.audio.autoplay = true;
  }

  get id(): string {
    return this.info.sessionId;
  }

  async connect(): Promise<void> {
    this.room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
      if (track.kind === Track.Kind.Video) {
        track.attach(this.video);
        void this.video.play().catch(() => undefined);
      } else if (track.kind === Track.Kind.Audio) {
        track.attach(this.audio);
      }
    });
    this.room.on(RoomEvent.Disconnected, () => {
      if (!this.closedByUs) this.ev.closed('영상 연결(LiveKit)이 끊겼습니다.');
    });
    await this.room.connect(this.info.livekitUrl, this.info.livekitToken);

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(this.info.wsUrl);
      this.ws = ws;
      let ready = false;
      const done = () => {
        if (!ready) {
          ready = true;
          resolve();
        }
      };
      // 연결 상태 이벤트가 안 오더라도 일정 시간 뒤 진행
      const fallback = window.setTimeout(done, 8000);
      ws.onopen = () => undefined;
      ws.onerror = () => {
        if (!ready) reject(new Error('LiveAvatar 명령 채널(WebSocket) 연결 실패'));
      };
      ws.onclose = () => {
        window.clearInterval(this.keepAlive);
        if (!ready) reject(new Error('LiveAvatar 명령 채널이 닫혔습니다.'));
        else if (!this.closedByUs) this.ev.closed('LiveAvatar 명령 채널이 닫혔습니다 (세션 만료 또는 네트워크).');
      };
      ws.onmessage = (m) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(m.data));
        } catch {
          return;
        }
        const type = String(msg['type'] ?? msg['event_type'] ?? '');
        const srcUuid = String(msg['source_event_id'] ?? '');
        const src = srcUuid && srcUuid === this.uttUuid ? this.current ?? '' : '';
        if (type === 'session.state_updated' && String(msg['state'] ?? (msg['data'] as Record<string, unknown>)?.['state']) === 'connected') {
          window.clearTimeout(fallback);
          done();
        } else if (type === 'agent.speak_started') {
          if (src && src === this.current) this.ev.started(src);
        } else if (type === 'agent.speak_ended') {
          if (src && src === this.current) {
            this.current = null;
            this.ev.ended(src, false);
          }
        } else if (type === 'agent.speak_interrupted') {
          if (src && src === this.current) {
            this.current = null;
            this.ev.ended(src, true);
          }
        } else if (type === 'error') {
          const e = (msg['error'] ?? {}) as Record<string, unknown>;
          this.ev.error(`LiveAvatar 오류(${String(e['type'] ?? '')}): ${String(e['message'] ?? JSON.stringify(msg))}`);
        } else if (type === 'warning') {
          console.warn('[liveavatar]', JSON.stringify(msg['warning'] ?? msg));
        }
      };
    });
    // 5분 무활동 시 세션이 닫히므로 주기적으로 keep-alive
    this.keepAlive = window.setInterval(() => this.cmd({ type: 'session.keep_alive' }), 60_000);
  }

  private cmd(o: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ event_id: o['event_id'] ?? crypto.randomUUID(), ...o }));
    return true;
  }

  beginUtterance(id: string): void {
    this.current = id;
    this.uttUuid = crypto.randomUUID();
  }

  async appendAudio(id: string, buf: AudioBuffer, pauseBeforeMs: number): Promise<void> {
    if (id !== this.current) return;
    const mono = await resampleMono(buf);
    let pcm = floatToPcm16(mono);
    if (pauseBeforeMs > 0) {
      const sil = new Uint8Array(Math.round((LIVE_SAMPLE_RATE * pauseBeforeMs) / 1000) * 2);
      const joined = new Uint8Array(sil.length + pcm.length);
      joined.set(sil);
      joined.set(pcm, sil.length);
      pcm = joined;
    }
    for (const piece of splitPcm(pcm)) {
      if (id !== this.current) return;
      if (!this.cmd({ type: 'agent.speak', event_id: this.uttUuid, audio: bytesToBase64(piece) })) {
        this.ev.error('LiveAvatar 연결이 끊겨 음성을 보낼 수 없습니다.');
        return;
      }
    }
  }

  endUtterance(id: string): void {
    if (id === this.current) this.cmd({ type: 'agent.speak_end', event_id: this.uttUuid });
  }

  interrupt(): void {
    const id = this.current;
    this.current = null;
    this.cmd({ type: 'agent.interrupt' });
    if (id) this.ev.ended(id, true);
  }

  /** 실시간 세션은 일시정지가 없어 끊는다 */
  pause(): boolean {
    this.interrupt();
    return false;
  }

  resume(): void {
    /* 없음 */
  }

  setVolume(v: number): void {
    this.audio.volume = v;
  }

  async setOutputDevice(id: string): Promise<void> {
    const a = this.audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    await a.setSinkId?.(id === 'default' ? '' : id).catch(() => undefined);
  }

  async close(): Promise<void> {
    this.closedByUs = true;
    window.clearInterval(this.keepAlive);
    try {
      this.ws?.close();
    } catch {
      /* 무시 */
    }
    await this.room.disconnect().catch(() => undefined);
  }
}
