// 대사 → 발화 계획 → TTS(캐시) → Stage 로 문장 단위 전송.
// 첫 문장 합성을 Claude 태깅과 동시에 시작해서, 입력 후 음성이 나오기까지의 지연을 줄인다.

import { uid } from '@shared/defaults';
import { ToControl, ToStage, type StageEvent } from '@shared/ipc';
import type {
  ChunkPlan,
  ClipSource,
  CueItem,
  CueSheet,
  PrecacheProgress,
  SentenceAnalysis,
  Settings,
  SpeakRequest,
  SpeechChunk,
  SpeechState,
  Toast,
  TTSProviderId,
  TTSStatus,
} from '@shared/types';
import { GesturePlanner } from '@nlp/planner';
import { parseScript, textHash, type ParsedSentence } from '@nlp/script';
import { tagSentencesWithClaude } from '@nlp/claudeTagger';
import { TTSCache } from '@tts/cache';
import { createProviders } from '@tts/registry';
import { TTSConfigError, TTSNetworkError, type TTSProvider, type TTSResult } from '@tts/types';
import type { SecretStore } from './store';
import type { VideoManager } from './video/manager';
import { joinAudio } from './video/audio';
import { motionFromPlans } from './video/motion';
import { VideoNetworkError } from './video/types';

interface Deps {
  settings: () => Settings;
  secrets: SecretStore;
  cacheDir: string;
  toStage: (channel: string, payload?: unknown) => void;
  toControl: (channel: string, payload?: unknown) => void;
  findCue: (sheetId: string, cueId: string) => Promise<CueItem | null>;
  video: VideoManager;
}

interface Utterance {
  id: string;
  text: string;
  cueId: string | null;
  total: number;
  abort: AbortController;
}

const LIVE_CLAUDE_TIMEOUT_MS = 1500;
const PRECACHE_CLAUDE_TIMEOUT_MS = 20000;

export class SpeechEngine {
  readonly providers: Record<TTSProviderId, TTSProvider>;
  private cache: TTSCache;
  private planner = new GesturePlanner();
  private order: Utterance[] = [];
  private state: SpeechState = idleState();
  private status: TTSStatus;
  private warnedFallback = false;
  private precacheQueue: Promise<unknown> = Promise.resolve();

  constructor(private deps: Deps) {
    this.providers = createProviders({ get: (n) => deps.secrets.get(n) });
    this.cache = new TTSCache(deps.cacheDir);
    this.status = { provider: deps.settings().tts.provider, connection: 'unknown', message: '', lastLatencyMs: null };
  }

  // ------------------------------------------------------------ 상태

  getState(): SpeechState {
    return this.state;
  }

  getTTSStatus(): TTSStatus {
    return this.status;
  }

  private setState(patch: Partial<SpeechState>): void {
    this.state = { ...this.state, ...patch, queueLength: Math.max(0, this.order.length - 1) };
    this.deps.toControl(ToControl.state, this.state);
  }

  private setStatus(patch: Partial<TTSStatus>): void {
    this.status = { ...this.status, ...patch };
    this.deps.toControl(ToControl.ttsStatus, this.status);
  }

  private toast(level: Toast['level'], message: string): void {
    this.deps.toControl(ToControl.toast, { level, message } satisfies Toast);
  }

  /** 설정 변경 후 연결 확인 + Azure 사전 연결 */
  async checkConnection(): Promise<TTSStatus> {
    const s = this.deps.settings();
    const p = this.providers[s.tts.provider];
    const cfg = p.isConfigured();
    if (!cfg.ok) {
      this.setStatus({ provider: p.id, connection: 'not-configured', message: cfg.reason ?? '' });
      return this.status;
    }
    if (!p.check) {
      this.setStatus({ provider: p.id, connection: 'ok', message: p.id === 'mock' ? '테스트용 음성' : '' });
      return this.status;
    }
    try {
      await p.check(s.tts);
      this.setStatus({ provider: p.id, connection: 'ok', message: '연결됨' });
      (p as { warmUp?: (s: Settings['tts']) => void }).warmUp?.(s.tts);
    } catch (err) {
      const offline = err instanceof TTSNetworkError;
      this.setStatus({ provider: p.id, connection: offline ? 'offline' : 'error', message: (err as Error).message });
    }
    const fb = s.tts.fallbackProvider ? this.providers[s.tts.fallbackProvider] : null;
    (fb as { warmUp?: () => void } | null)?.warmUp?.();
    return this.status;
  }

  // ------------------------------------------------------------ 재생 제어

  async speak(req: SpeakRequest): Promise<{ utteranceId: string } | null> {
    const text = req.text.trim();
    if (!text) return null;
    const s = this.deps.settings();
    const mode = req.mode ?? s.playback.whileSpeaking;
    if (mode === 'interrupt') this.stop();

    let cue: CueItem | null = null;
    if (req.sheetId && req.cueId) cue = await this.deps.findCue(req.sheetId, req.cueId);
    const rate = req.overrides?.rate ?? cue?.rate ?? s.tts.rate;

    if (s.avatarBackend === 'video') {
      // 큐시트: 미리 렌더링된 영상이 있으면 바로 재생 (네트워크 불필요)
      const plainCue = cue && cue.text.trim() === text && !req.overrides?.emotion && !req.overrides?.gesture && req.overrides?.rate == null;
      if (cue && plainCue) {
        const clip = await this.deps.video.clipForCue(cue, this.voiceSig(rate));
        if (clip) return this.playClip(text, cue.id, clip);
      }
      // 실시간 입력(또는 영상이 아직 없는 큐): 스트리밍 세션으로 읽는다
      if (!this.deps.video.streamReady()) {
        const vs = this.deps.video.getStatus();
        this.toast(
          'error',
          cue
            ? '이 큐의 영상이 아직 준비되지 않았고 실시간 세션도 연결되어 있지 않아 읽을 수 없습니다.'
            : `실시간 입력 불가: AI 휴먼 세션이 연결되어 있지 않습니다${vs.message ? ` (${vs.message})` : ''}.`,
        );
        if (mode === 'interrupt') this.stop();
        return null;
      }
      if (cue) this.toast('warn', '이 큐의 영상이 아직 준비되지 않아 실시간 세션으로 읽습니다.');
    }

    const sentences = parseScript(text);
    const utt: Utterance = { id: uid('utt_'), text, cueId: req.cueId ?? null, total: sentences.length, abort: new AbortController() };
    this.order.push(utt);
    if (this.order.length === 1) {
      this.setState({ status: 'preparing', utteranceId: utt.id, text, chunkText: '', chunkIndex: 0, chunkTotal: utt.total, progress: 0, cueId: utt.cueId });
    } else this.setState({});

    this.deps.toStage(ToStage.utteranceBegin, { utteranceId: utt.id, total: utt.total, text });

    // 합성은 바로 시작 (첫 문장 지연 최소화)
    const audio = this.synthSequential(sentences, rate, utt.abort.signal);
    // 그 사이에 제스처/감정 계획 (Claude 는 선택, 제한 시간 안에 안 오면 규칙 기반)
    const analysis = await this.analysisFor(text, sentences, cue, LIVE_CLAUDE_TIMEOUT_MS);
    const plans = this.planner.planParsed(sentences, {
      density: s.nlp.gestureDensity,
      defaultEmotion: req.overrides?.emotion ?? cue?.emotion ?? '',
      firstGesture: req.overrides?.gesture ?? cue?.gesture ?? '',
      analysis,
    });

    void (async () => {
      for (let i = 0; i < plans.length; i++) {
        let res: (TTSResult & { providerId: TTSProviderId; fromCache: boolean }) | null = null;
        if (plans[i].text) try {
          res = await audio[i];
        } catch (err) {
          if (utt.abort.signal.aborted) return;
          this.toast('error', `음성 합성 실패: ${(err as Error).message}`);
        }
        if (utt.abort.signal.aborted) return;
        this.deps.toStage(ToStage.chunk, this.toChunk(utt, i, plans[i], res));
      }
    })();
    return { utteranceId: utt.id };
  }

  private playClip(text: string, cueId: string, clip: ClipSource): { utteranceId: string } {
    const utt: Utterance = { id: uid('utt_'), text, cueId, total: 1, abort: new AbortController() };
    this.order.push(utt);
    if (this.order.length === 1) {
      this.setState({ status: 'preparing', utteranceId: utt.id, text, chunkText: '', chunkIndex: 0, chunkTotal: 1, progress: 0, cueId });
    } else this.setState({});
    // 화면 표시용 문장은 태그를 뺀 텍스트
    const display = parseScript(text).map((x) => x.text).filter(Boolean).join(' ');
    this.deps.toStage(ToStage.clip, { utteranceId: utt.id, text: display || text, clip });
    return { utteranceId: utt.id };
  }

  /** 음성 설정 서명 (영상 캐시 키에 사용: 목소리나 속도가 바뀌면 영상도 다시 만든다) */
  voiceSig(rate: number): string {
    const s = this.deps.settings();
    const p = this.providers[s.tts.provider];
    return `${p.id}|${p.voiceKey(s.tts)}|${rate}`;
  }

  private toChunk(
    utt: Utterance,
    index: number,
    plan: ChunkPlan,
    res: (TTSResult & { providerId: TTSProviderId; fromCache: boolean }) | null,
  ): SpeechChunk {
    const audio = res?.audio;
    return {
      ...plan,
      utteranceId: utt.id,
      index,
      total: utt.total,
      audio: audio ? audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer : null,
      audioMime: res?.mime ?? '',
      visemes: res?.visemes ?? [],
      words: res?.words ?? [],
      durationMs: res?.durationMs ?? 0,
      lipsync: res?.lipsync ?? 'amplitude',
      fromCache: res?.fromCache ?? false,
      providerId: res?.providerId ?? '',
    };
  }

  /** 문장들을 순서대로 합성. 각 문장의 Promise 를 즉시 돌려준다. */
  private synthSequential(sentences: ParsedSentence[], rate: number, signal: AbortSignal) {
    const out: Promise<TTSResult & { providerId: TTSProviderId; fromCache: boolean }>[] = [];
    let prev: Promise<unknown> = Promise.resolve();
    for (const s of sentences) {
      if (!s.text) {
        out.push(Promise.reject(new Error('empty')));
        out[out.length - 1].catch(() => undefined);
        continue;
      }
      const p = prev.then(() => {
        if (signal.aborted) throw new DOMException('aborted', 'AbortError');
        return this.getAudio(s.text, rate, signal);
      });
      p.catch(() => undefined);
      prev = p.catch(() => undefined);
      out.push(p);
    }
    return out;
  }

  /** 캐시 → 주 공급자 → (네트워크 오류 시) 대체 공급자 순 */
  async getAudio(text: string, rate: number, signal?: AbortSignal): Promise<TTSResult & { providerId: TTSProviderId; fromCache: boolean }> {
    if (!text) throw new Error('빈 문장');
    const s = this.deps.settings();
    const primary = this.providers[s.tts.provider];
    const fallback = s.tts.fallbackProvider && s.tts.fallbackProvider !== s.tts.provider ? this.providers[s.tts.fallbackProvider] : null;

    const keyOf = (p: TTSProvider) => this.cache.key(p.id, p.voiceKey(s.tts), rate, text);
    const hit = await this.cache.get(keyOf(primary));
    if (hit) return { ...hit, providerId: primary.id, fromCache: true };

    const tryProvider = async (p: TTSProvider) => {
      const cfg = p.isConfigured();
      if (!cfg.ok) throw new TTSConfigError(cfg.reason ?? '설정되지 않음');
      const t0 = Date.now();
      const res = await p.synthesize({ text, settings: s.tts, rate }, signal);
      if (p.id === primary.id) this.setStatus({ provider: p.id, connection: 'ok', message: '연결됨', lastLatencyMs: Date.now() - t0 });
      void this.cache.put(keyOf(p), res, { text, provider: p.id }).catch((e) => console.warn('[cache] write failed', e));
      return { ...res, providerId: p.id, fromCache: false };
    };

    try {
      return await tryProvider(primary);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      const offline = err instanceof TTSNetworkError;
      const notConfigured = err instanceof TTSConfigError;
      if (offline) this.setStatus({ provider: primary.id, connection: 'offline', message: (err as Error).message });
      else if (notConfigured) this.setStatus({ provider: primary.id, connection: 'not-configured', message: (err as Error).message });
      if (fallback && (offline || notConfigured)) {
        const fbHit = await this.cache.get(keyOf(fallback));
        if (fbHit) return { ...fbHit, providerId: fallback.id, fromCache: true };
        if (fallback.isConfigured().ok) {
          if (!this.warnedFallback) {
            this.warnedFallback = true;
            this.toast('warn', `${offline ? '네트워크 연결이 끊겨' : '주 음성이 설정되지 않아'} 대체 음성(${fallback.id})으로 읽습니다.`);
          }
          return await tryProvider(fallback);
        }
      }
      throw err;
    }
  }

  private async analysisFor(
    text: string,
    sentences: ParsedSentence[],
    cue: CueItem | null,
    timeoutMs: number,
  ): Promise<SentenceAnalysis[] | null> {
    if (cue?.analysis && cue.analysis.textHash === textHash(text)) return cue.analysis.sentences;
    const s = this.deps.settings();
    const key = this.deps.secrets.get('anthropicKey');
    if (!s.nlp.claudeEnabled || !key) return null;
    try {
      return await tagSentencesWithClaude(
        sentences.map((x) => x.text),
        { apiKey: key, model: s.nlp.claudeModel, timeoutMs },
      );
    } catch (err) {
      this.toast('warn', `Claude 태깅 실패, 규칙 기반으로 진행: ${(err as Error).message}`);
      return null;
    }
  }

  stop(): void {
    for (const u of this.order) u.abort.abort();
    this.order = [];
    this.deps.toStage(ToStage.stop);
    this.setState(idleState());
  }

  pause(): void {
    if (this.state.status === 'idle') return;
    this.deps.toStage(ToStage.pause);
  }

  resume(): void {
    this.deps.toStage(ToStage.resume);
  }

  /** Stage 가 보낸 재생 이벤트로 상태를 갱신 */
  onStageEvent(ev: StageEvent): void {
    switch (ev.type) {
      case 'utteranceStart': {
        const u = this.order.find((x) => x.id === ev.utteranceId);
        if (u) this.setState({ status: 'speaking', utteranceId: u.id, text: u.text, cueId: u.cueId, chunkTotal: u.total, progress: 0 });
        break;
      }
      case 'chunkStart':
        this.setState({ status: 'speaking', chunkIndex: ev.index, chunkTotal: ev.total, chunkText: ev.text });
        break;
      case 'progress':
        if (ev.utteranceId === this.state.utteranceId)
          this.setState({ progress: Math.min(1, (ev.index + ev.chunkProgress) / Math.max(1, ev.total)) });
        break;
      case 'waiting':
        if (ev.utteranceId === this.state.utteranceId) this.setState({ status: 'preparing' });
        break;
      case 'paused':
        if (this.state.status !== 'idle') this.setState({ status: 'paused' });
        break;
      case 'resumed':
        if (this.state.status === 'paused') this.setState({ status: 'speaking' });
        break;
      case 'utteranceEnd': {
        this.order = this.order.filter((u) => u.id !== ev.utteranceId);
        const next = this.order[0];
        if (next) this.setState({ status: 'preparing', utteranceId: next.id, text: next.text, cueId: next.cueId, chunkIndex: 0, chunkTotal: next.total, chunkText: '', progress: 0 });
        else this.setState(idleState());
        break;
      }
      case 'error':
        this.toast('error', `재생 오류: ${ev.message}`);
        break;
    }
  }

  // ------------------------------------------------------------ 큐시트 사전 캐싱

  /** 항목들의 음성과 (설정 시) Claude 분석을 미리 만들어 둔다. 갱신된 시트를 돌려준다. */
  precache(sheet: CueSheet, itemIds: string[] | null, save: (s: CueSheet) => Promise<CueSheet>): Promise<CueSheet> {
    const job = this.precacheQueue.then(() => this.runPrecache(sheet, itemIds, save));
    this.precacheQueue = job.catch(() => undefined);
    return job;
  }

  private async runPrecache(sheet: CueSheet, itemIds: string[] | null, save: (s: CueSheet) => Promise<CueSheet>): Promise<CueSheet> {
    const s = this.deps.settings();
    const targets = sheet.items.filter((it) => (itemIds ? itemIds.includes(it.id) : true) && it.text.trim());
    const report = (p: PrecacheProgress) => this.deps.toControl(ToControl.cacheProgress, p);
    for (const item of targets) {
      report({ sheetId: sheet.id, itemId: item.id, status: 'pending' });
      try {
        const sentences = parseScript(item.text);
        const hash = textHash(item.text);
        if (s.nlp.claudeEnabled && this.deps.secrets.get('anthropicKey') && item.analysis?.textHash !== hash) {
          const a = await this.analysisFor(item.text, sentences, null, PRECACHE_CLAUDE_TIMEOUT_MS);
          if (a) item.analysis = { textHash: hash, sentences: a };
        }
        const rate = item.rate ?? s.tts.rate;
        for (const sen of sentences) if (sen.text) await this.getAudio(sen.text, rate);
        item.cacheStatus = 'ready';
        item.cacheError = undefined;
        report({ sheetId: sheet.id, itemId: item.id, status: 'ready' });
      } catch (err) {
        item.cacheStatus = 'error';
        item.cacheError = (err as Error).message;
        report({ sheetId: sheet.id, itemId: item.id, status: 'error', error: item.cacheError });
        continue;
      }
      if (s.avatarBackend === 'video' && this.deps.video.canRender()) await this.renderCueVideo(sheet.id, item, report);
    }
    return save(sheet);
  }

  /** 큐 대사 전체 음성(문장 사이 쉼 포함)으로 AI 휴먼 영상을 미리 만든다 */
  private async renderCueVideo(sheetId: string, item: CueItem, report: (p: PrecacheProgress) => void): Promise<void> {
    const s = this.deps.settings();
    const rate = item.rate ?? s.tts.rate;
    const sig = this.voiceSig(rate);
    report({ sheetId, itemId: item.id, status: 'pending', kind: 'video', detail: '영상 준비 중' });
    try {
      if (!(await this.deps.video.clipForCue(item, sig))) {
        const sentences = parseScript(item.text);
        const plans = this.planner.planParsed(sentences, {
          density: s.nlp.gestureDensity,
          defaultEmotion: item.emotion,
          firstGesture: item.gesture,
          analysis: item.analysis && item.analysis.textHash === textHash(item.text) ? item.analysis.sentences : null,
        });
        const pieces: { audio: Buffer; mime: string; pauseBeforeMs: number }[] = [];
        for (let i = 0; i < sentences.length; i++) {
          if (!sentences[i].text) continue;
          const a = await this.getAudio(sentences[i].text, rate);
          const pause = pieces.length ? (plans[i - 1]?.pauseAfterMs ?? 0) + (plans[i]?.pauseBeforeMs ?? 0) : 0;
          pieces.push({ audio: a.audio, mime: a.mime, pauseBeforeMs: pause });
        }
        const joined = joinAudio(pieces);
        await this.deps.video.renderCue(
          item,
          sig,
          { ...joined, durationMs: joined.durationMs || pieces.length * 2000, motion: motionFromPlans(plans) },
          (detail) => report({ sheetId, itemId: item.id, status: 'pending', kind: 'video', detail }),
        );
      }
      item.videoStatus = 'ready';
      item.videoError = undefined;
      report({ sheetId, itemId: item.id, status: 'ready', kind: 'video' });
    } catch (err) {
      item.videoStatus = 'error';
      item.videoError = (err instanceof VideoNetworkError ? '네트워크 오류: ' : '') + (err as Error).message;
      report({ sheetId, itemId: item.id, status: 'error', kind: 'video', error: item.videoError });
    }
  }

  cueClip(item: CueItem): Promise<ClipSource | null> {
    const s = this.deps.settings();
    return this.deps.video.clipForCue(item, this.voiceSig(item.rate ?? s.tts.rate));
  }

  async isVideoCached(item: CueItem): Promise<boolean> {
    return !!(await this.cueClip(item));
  }

  /** 현재 음성 설정 기준으로 이 항목이 모두 캐시돼 있는지 */
  async isCached(item: CueItem): Promise<boolean> {
    const s = this.deps.settings();
    const p = this.providers[s.tts.provider];
    const rate = item.rate ?? s.tts.rate;
    for (const sen of parseScript(item.text)) {
      if (!sen.text) continue;
      if (!(await this.cache.has(this.cache.key(p.id, p.voiceKey(s.tts), rate, sen.text)))) return false;
    }
    return true;
  }

  clearCache(): Promise<number> {
    return this.cache.clear();
  }
}

function idleState(): SpeechState {
  return { status: 'idle', utteranceId: null, text: '', chunkText: '', chunkIndex: 0, chunkTotal: 0, progress: 0, cueId: null, queueLength: 0 };
}
