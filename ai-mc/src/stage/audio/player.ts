// 발화 재생기: 문장(chunk) 단위 오디오를 순서대로 재생하고, 재생 시각을 기준으로
// 립싱크·제스처·표정 이벤트를 발생시킨다. 일시정지는 AudioContext 를 멈춰 시각 자체를 멈춘다.

import type { SpeechChunk } from '@shared/types';

interface UttState {
  id: string;
  total: number;
  chunks: (SpeechChunk | undefined)[];
  buffers: (Promise<AudioBuffer | null> | undefined)[];
  started: boolean;
  next: number;
}

interface Current {
  utt: UttState;
  index: number;
  chunk: SpeechChunk;
  buffer: AudioBuffer | null;
  source: AudioBufferSourceNode | null;
  start: number; // ctx 시각 (초)
  durationS: number;
  firedGestures: number;
  firedEmphasis: number;
  gestureTimes: { t: number; idx: number }[];
  emphasisTimes: number[];
}

export interface PlayerHooks {
  utteranceStart(id: string): void;
  chunkStart(c: SpeechChunk): void;
  chunkEnd(c: SpeechChunk, nextPauseMs: number): void;
  utteranceEnd(id: string, stopped: boolean): void;
  progress(id: string, index: number, total: number, frac: number): void;
  waiting(id: string, index: number): void;
  gesture(c: SpeechChunk, i: number): void;
  emphasis(c: SpeechChunk): void;
  error(msg: string): void;
}

const GESTURE_LEAD_S = 0.18;

export class SpeechPlayer {
  readonly ctx = new AudioContext({ latencyHint: 'interactive' });
  private gain = this.ctx.createGain();
  private analyser = this.ctx.createAnalyser();
  private timeData = new Float32Array(1024);
  private freqData = new Uint8Array(512);
  private utts: UttState[] = [];
  private cur: Current | null = null;
  private gapUntil = 0;
  private waitingReported = false;
  private lastProgress = 0;
  paused = false;

  constructor(private hooks: PlayerHooks) {
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.3;
    this.gain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    const c = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (!c.setSinkId) return;
    try {
      await c.setSinkId(deviceId === 'default' ? '' : deviceId);
    } catch (err) {
      this.hooks.error(`오디오 출력 장치 변경 실패: ${(err as Error).message}`);
    }
  }

  setVolume(v: number): void {
    this.gain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, v)), this.ctx.currentTime, 0.05);
  }

  begin(id: string, total: number): void {
    this.utts.push({ id, total, chunks: new Array(total), buffers: new Array(total), started: false, next: 0 });
  }

  addChunk(c: SpeechChunk): void {
    const u = this.utts.find((x) => x.id === c.utteranceId);
    if (!u) return;
    u.chunks[c.index] = c;
    // 도착 즉시 디코딩해 둔다 (재생 시작 지연 최소화)
    const pcm = c.audio ? decodePcmWav(this.ctx, c.audio) : null;
    u.buffers[c.index] = pcm
      ? Promise.resolve(pcm)
      : c.audio
      ? this.ctx.decodeAudioData(c.audio.slice(0)).catch((err) => {
          this.hooks.error(`오디오 디코딩 실패: ${err}`);
          return null;
        })
      : Promise.resolve(null);
    // 렌더 프레임을 기다리지 않고 바로 시작 (GPU 가 느린 PC 에서도 시작 지연 최소화)
    if (!this.cur && !this.paused && this.ctx.currentTime >= this.gapUntil) void this.startNext();
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    void this.ctx.suspend();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    void this.ctx.resume();
  }

  stop(): void {
    if (this.cur?.source) {
      try {
        this.cur.source.onended = null;
        this.cur.source.stop();
      } catch {
        /* 이미 멈춤 */
      }
    }
    const id = this.cur?.utt.id ?? this.utts[0]?.id;
    this.cur = null;
    this.utts = [];
    this.gapUntil = 0;
    if (this.paused) this.resume();
    if (id) this.hooks.utteranceEnd(id, true);
  }

  get speaking(): boolean {
    return !!this.cur;
  }

  get busy(): boolean {
    return !!this.cur || this.utts.length > 0;
  }

  /** 현재 오디오 위치(ms). 말하지 않으면 -1 */
  get positionMs(): number {
    if (!this.cur) return -1;
    return (this.ctx.currentTime - this.cur.start) * 1000;
  }

  levels(): { rms: number; hiRatio: number } {
    if (!this.cur?.source) return { rms: 0, hiRatio: 0 };
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i++) sum += this.timeData[i] * this.timeData[i];
    const rms = Math.sqrt(sum / this.timeData.length);
    this.analyser.getByteFrequencyData(this.freqData);
    const binHz = this.ctx.sampleRate / this.analyser.fftSize;
    const split = Math.floor(2500 / binHz);
    let lo = 0;
    let hi = 0;
    for (let i = 2; i < this.freqData.length; i++) (i < split ? (lo += this.freqData[i]) : (hi += this.freqData[i]));
    return { rms, hiRatio: lo + hi > 0 ? hi / (lo + hi) : 0 };
  }

  /** 매 프레임 호출 */
  tick(): void {
    if (this.paused) return;
    const now = this.ctx.currentTime;
    const c = this.cur;
    if (c) {
      const t = now - c.start;
      while (c.firedGestures < c.gestureTimes.length && t >= c.gestureTimes[c.firedGestures].t - GESTURE_LEAD_S) {
        this.hooks.gesture(c.chunk, c.gestureTimes[c.firedGestures].idx);
        c.firedGestures++;
      }
      while (c.firedEmphasis < c.emphasisTimes.length && t >= c.emphasisTimes[c.firedEmphasis]) {
        this.hooks.emphasis(c.chunk);
        c.firedEmphasis++;
      }
      if (performance.now() - this.lastProgress > 100) {
        this.lastProgress = performance.now();
        this.hooks.progress(c.utt.id, c.index, c.utt.total, Math.min(1, t / Math.max(0.01, c.durationS)));
      }
      if (t >= c.durationS + 0.02) this.finishChunk();
      return;
    }
    if (now < this.gapUntil) return;
    void this.startNext();
  }

  private starting = false;

  private async startNext(): Promise<void> {
    if (this.starting) return;
    const u = this.utts[0];
    if (!u) return;
    const index = u.next;
    if (index >= u.total) {
      this.utts.shift();
      this.hooks.utteranceEnd(u.id, false);
      return;
    }
    const chunk = u.chunks[index];
    if (!chunk) {
      if (!this.waitingReported) {
        this.waitingReported = true;
        this.hooks.waiting(u.id, index);
      }
      return;
    }
    this.waitingReported = false;
    this.starting = true;
    try {
      if (!u.started) {
        u.started = true;
        this.hooks.utteranceStart(u.id);
        if (chunk.pauseBeforeMs > 0) {
          this.gapUntil = this.ctx.currentTime + chunk.pauseBeforeMs / 1000;
          chunk.pauseBeforeMs = 0;
          return;
        }
      }
      const buffer = (await u.buffers[index]) ?? null;
      if (this.utts[0] !== u) return; // 그 사이 정지됨
      const durationS = buffer ? buffer.duration : 0;
      let source: AudioBufferSourceNode | null = null;
      const start = this.ctx.currentTime + 0.01;
      if (buffer) {
        source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.gain);
        source.start(start);
      }
      const gestureTimes = chunk.gestures
        .map((g, idx) => ({ t: this.timeOf(chunk, g.charIndex, durationS), idx }))
        .sort((a, b) => a.t - b.t);
      const emphasisTimes = chunk.emphasis.map((e) => this.timeOf(chunk, e.charIndex, durationS)).sort((a, b) => a - b);
      this.cur = { utt: u, index, chunk, buffer, source, start, durationS, firedGestures: 0, firedEmphasis: 0, gestureTimes, emphasisTimes };
      u.next = index + 1;
      this.hooks.chunkStart(chunk);
    } finally {
      this.starting = false;
    }
  }

  private finishChunk(): void {
    const c = this.cur!;
    this.cur = null;
    const next = c.utt.chunks[c.index + 1];
    const pause = c.chunk.pauseAfterMs + (next?.pauseBeforeMs ?? 0);
    // 문장 사이 기본 쉼 (자연스러운 호흡)
    const gap = c.index + 1 < c.utt.total ? 0.12 + pause / 1000 : 0;
    this.gapUntil = this.ctx.currentTime + gap;
    this.hooks.chunkEnd(c.chunk, pause);
  }

  /** 글자 위치 → 오디오 시각(초): word boundary 가 있으면 사용, 없으면 글자 비율 */
  private timeOf(c: SpeechChunk, charIndex: number, durationS: number): number {
    if (c.words.length) {
      let best = c.words[0];
      for (const w of c.words) if (w.charIndex <= charIndex) best = w;
      return best.t / 1000;
    }
    const len = Math.max(1, c.text.length);
    return (charIndex / len) * durationS * 0.92;
  }
}

/** 16bit PCM WAV 는 직접 풀어서 동기적으로 AudioBuffer 를 만든다 (decodeAudioData 왕복 대기 제거). 그 밖의 형식은 null. */
export function decodePcmWav(ctx: BaseAudioContext, data: ArrayBuffer): AudioBuffer | null {
  if (data.byteLength < 44) return null;
  const v = new DataView(data);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let off = 12;
  let channels = 0;
  let rate = 0;
  let bits = 0;
  let format = 0;
  while (off + 8 <= data.byteLength) {
    const id = tag(off);
    let size = v.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ') {
      format = v.getUint16(body, true);
      channels = v.getUint16(body + 2, true);
      rate = v.getUint32(body + 4, true);
      bits = v.getUint16(body + 14, true);
    } else if (id === 'data') {
      if (format !== 1 || bits !== 16 || !channels || !rate) return null;
      size = Math.min(size, data.byteLength - body);
      const frames = Math.floor(size / (2 * channels));
      if (frames <= 0) return null;
      const buf = ctx.createBuffer(channels, frames, rate);
      for (let ch = 0; ch < channels; ch++) {
        const out = buf.getChannelData(ch);
        for (let i = 0; i < frames; i++) out[i] = v.getInt16(body + (i * channels + ch) * 2, true) / 32768;
      }
      return buf;
    }
    off = body + size + (size & 1);
  }
  return null;
}
