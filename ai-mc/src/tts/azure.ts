// Azure Speech TTS: SSML 합성 + viseme / word boundary 이벤트 수집.
// 합성기를 재사용하고 연결을 미리 열어 첫 음성까지의 지연을 줄인다.

import * as sdk from 'microsoft-cognitiveservices-speech-sdk';
import type { TTSSettings, Viseme, VoiceOption, WordMark } from '@shared/types';
import { TTSConfigError, TTSNetworkError, type SecretReader, type TTSProvider, type TTSRequest, type TTSResult } from './types';
import { wavDurationMs } from './wav';

const TICKS_PER_MS = 10_000;

function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}

function pct(n: number): string {
  return `${n >= 0 ? '+' : ''}${Math.round(n)}%`;
}

export function buildSsml(text: string, voice: string, rate: number, pitch: number): string {
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="ko-KR">` +
    `<voice name="${escapeXml(voice)}"><prosody rate="${pct(rate)}" pitch="${pct(pitch)}">${escapeXml(text)}</prosody></voice></speak>`
  );
}

export class AzureProvider implements TTSProvider {
  readonly id = 'azure' as const;
  private synth: sdk.SpeechSynthesizer | null = null;
  private synthKey = '';
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private secrets: SecretReader) {}

  voiceKey(s: TTSSettings): string {
    return `${s.azureVoice}|p${s.pitch}`;
  }

  isConfigured(): { ok: boolean; reason?: string } {
    if (!this.secrets.get('azureKey')) return { ok: false, reason: 'Azure Speech 키가 없습니다. 설정 > API 키에서 입력하세요.' };
    return { ok: true };
  }

  private getSynth(s: TTSSettings): sdk.SpeechSynthesizer {
    const key = this.secrets.get('azureKey');
    if (!key) throw new TTSConfigError('Azure Speech 키가 없습니다.');
    const id = `${key}|${s.azureRegion}|${s.azureVoice}`;
    if (this.synth && this.synthKey === id) return this.synth;
    this.dispose();
    const cfg = sdk.SpeechConfig.fromSubscription(key, s.azureRegion);
    cfg.speechSynthesisVoiceName = s.azureVoice;
    cfg.speechSynthesisOutputFormat = sdk.SpeechSynthesisOutputFormat.Riff24Khz16BitMonoPcm;
    // 문장부호 단위 word boundary 도 받는다
    cfg.setProperty('SpeechServiceResponse_RequestSentenceBoundary', 'false');
    this.synth = new sdk.SpeechSynthesizer(cfg, null);
    this.synthKey = id;
    try {
      sdk.Connection.fromSynthesizer(this.synth).openConnection();
    } catch {
      /* 사전 연결 실패는 무시: 실제 합성 때 다시 연결 */
    }
    return this.synth;
  }

  /** 설정 변경 시 미리 연결해 두기 */
  warmUp(s: TTSSettings): void {
    if (!this.isConfigured().ok) return;
    try {
      this.getSynth(s);
    } catch {
      /* ignore */
    }
  }

  dispose(): void {
    try {
      this.synth?.close();
    } catch {
      /* ignore */
    }
    this.synth = null;
    this.synthKey = '';
  }

  synthesize(req: TTSRequest, signal?: AbortSignal): Promise<TTSResult> {
    // 하나의 합성기에서 이벤트가 섞이지 않도록 직렬화
    const run = this.chain.then(() => this.synthOnce(req, signal));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private synthOnce(req: TTSRequest, signal?: AbortSignal): Promise<TTSResult> {
    if (signal?.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));
    const s = req.settings;
    const synth = this.getSynth(s);
    const visemes: Viseme[] = [];
    const rawWords: { t: number; dur: number; text: string; type: string }[] = [];
    synth.visemeReceived = (_s, e) => visemes.push({ t: e.audioOffset / TICKS_PER_MS, id: e.visemeId });
    synth.wordBoundary = (_s, e) =>
      rawWords.push({
        t: e.audioOffset / TICKS_PER_MS,
        dur: e.duration / TICKS_PER_MS,
        text: e.text,
        type: String(e.boundaryType),
      });

    const ssml = buildSsml(req.text, s.azureVoice, req.rate, s.pitch);
    return new Promise<TTSResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.dispose();
        reject(new TTSNetworkError('Azure 응답 시간 초과'));
      }, 15000);
      synth.speakSsmlAsync(
        ssml,
        (result) => {
          clearTimeout(timer);
          if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
            const audio = Buffer.from(result.audioData);
            resolve({
              audio,
              mime: 'audio/wav',
              visemes: visemes.sort((a, b) => a.t - b.t),
              words: alignWords(req.text, rawWords),
              durationMs: wavDurationMs(audio),
              lipsync: visemes.length ? 'viseme' : 'amplitude',
            });
            return;
          }
          const details = sdk.CancellationDetails.fromResult(result);
          this.dispose();
          const msg = details.errorDetails || result.errorDetails || '알 수 없는 오류';
          if (details.ErrorCode === sdk.CancellationErrorCode.AuthenticationFailure || details.ErrorCode === sdk.CancellationErrorCode.Forbidden)
            reject(new TTSConfigError(`Azure 인증 실패: 키와 지역(${s.azureRegion})을 확인하세요.`));
          else if (details.ErrorCode === sdk.CancellationErrorCode.ConnectionFailure || details.ErrorCode === sdk.CancellationErrorCode.ServiceTimeout)
            reject(new TTSNetworkError(`Azure 연결 실패: ${msg}`));
          else reject(new Error(`Azure 합성 실패: ${msg}`));
        },
        (err) => {
          clearTimeout(timer);
          this.dispose();
          reject(new TTSNetworkError(`Azure 오류: ${err}`));
        },
      );
    });
  }

  async listVoices(s: TTSSettings): Promise<VoiceOption[]> {
    const synth = this.getSynth(s);
    const res = await synth.getVoicesAsync('ko-KR');
    if (!res.voices?.length) throw new Error(res.errorDetails || '음성 목록을 가져오지 못했습니다.');
    return res.voices.map((v) => ({
      id: v.shortName,
      label: `${v.localName || v.displayName} (${v.shortName}${v.gender === sdk.SynthesisVoiceGender.Female ? ', 여성' : v.gender === sdk.SynthesisVoiceGender.Male ? ', 남성' : ''})`,
    }));
  }

  async check(s: TTSSettings): Promise<void> {
    const key = this.secrets.get('azureKey');
    if (!key) throw new TTSConfigError('Azure 키 없음');
    let res: Response;
    try {
      res = await fetch(`https://${s.azureRegion}.tts.speech.microsoft.com/cognitiveservices/voices/list`, {
        headers: { 'Ocp-Apim-Subscription-Key': key },
        signal: AbortSignal.timeout(5000),
      });
    } catch (err) {
      throw new TTSNetworkError(`Azure 연결 실패: ${(err as Error).message}`);
    }
    if (res.status === 401 || res.status === 403) throw new TTSConfigError('Azure 인증 실패');
    if (!res.ok) throw new Error(`Azure 상태 확인 실패: HTTP ${res.status}`);
  }
}

/** word boundary 텍스트를 원문 위치에 순서대로 맞춘다 (SSML 오프셋 대신 텍스트 검색) */
export function alignWords(text: string, raw: { t: number; dur: number; text: string; type: string }[]): WordMark[] {
  const out: WordMark[] = [];
  let cursor = 0;
  for (const w of raw) {
    if (!w.text) continue;
    const idx = text.indexOf(w.text, cursor);
    if (idx < 0) continue;
    out.push({ t: w.t, dur: w.dur, charIndex: idx, length: w.text.length, text: w.text });
    cursor = idx + w.text.length;
  }
  return out;
}
