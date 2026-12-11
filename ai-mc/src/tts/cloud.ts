// ElevenLabs / Google Cloud TTS / Naver CLOVA Voice (REST)

import type { TTSSettings, VoiceOption, WordMark } from '@shared/types';
import { fetchOrNetworkError, httpError, TTSConfigError, type SecretReader, type TTSProvider, type TTSRequest, type TTSResult } from './types';
import { visemesFromCharTimings } from './hangulVisemes';
import { wavDurationMs } from './wav';

// ---------------- ElevenLabs: 글자 단위 타임스탬프 → 한글 분해 viseme ----------------

export class ElevenLabsProvider implements TTSProvider {
  readonly id = 'elevenlabs' as const;
  constructor(private secrets: SecretReader) {}

  voiceKey(s: TTSSettings): string {
    return `${s.elevenVoiceId}|${s.elevenModel}`;
  }

  isConfigured(): { ok: boolean; reason?: string } {
    if (!this.secrets.get('elevenKey')) return { ok: false, reason: 'ElevenLabs API 키가 없습니다.' };
    return { ok: true };
  }

  async synthesize(req: TTSRequest, signal?: AbortSignal): Promise<TTSResult> {
    const s = req.settings;
    if (!s.elevenVoiceId) throw new TTSConfigError('ElevenLabs 음성 ID를 설정하세요.');
    const res = await fetchOrNetworkError(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(s.elevenVoiceId)}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: { 'xi-api-key': this.secrets.get('elevenKey'), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: req.text,
          model_id: s.elevenModel,
          language_code: 'ko',
          voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: Math.max(0.7, Math.min(1.2, 1 + req.rate / 100)) },
        }),
        signal,
      },
    );
    if (!res.ok) throw await httpError(res, 'ElevenLabs');
    const json = (await res.json()) as {
      audio_base64: string;
      alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
    };
    const audio = Buffer.from(json.audio_base64, 'base64');
    const al = json.alignment;
    if (!al?.characters?.length) return { audio, mime: 'audio/mpeg', visemes: [], words: [], durationMs: 0, lipsync: 'amplitude' };
    const starts = al.character_start_times_seconds.map((x) => x * 1000);
    const ends = al.character_end_times_seconds.map((x) => x * 1000);
    return {
      audio,
      mime: 'audio/mpeg',
      visemes: visemesFromCharTimings(al.characters, starts, ends),
      words: wordsFromChars(al.characters, starts, ends),
      durationMs: ends[ends.length - 1] ?? 0,
      lipsync: 'viseme',
    };
  }

  async listVoices(): Promise<VoiceOption[]> {
    const res = await fetchOrNetworkError('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': this.secrets.get('elevenKey') },
    });
    if (!res.ok) throw await httpError(res, 'ElevenLabs');
    const json = (await res.json()) as { voices: { voice_id: string; name: string }[] };
    return json.voices.map((v) => ({ id: v.voice_id, label: v.name }));
  }
}

function wordsFromChars(chars: string[], starts: number[], ends: number[]): WordMark[] {
  const words: WordMark[] = [];
  let i = 0;
  while (i < chars.length) {
    if (/\s/.test(chars[i])) {
      i++;
      continue;
    }
    const s = i;
    while (i < chars.length && !/\s/.test(chars[i])) i++;
    words.push({ t: starts[s], dur: ends[i - 1] - starts[s], charIndex: s, length: i - s, text: chars.slice(s, i).join('') });
  }
  return words;
}

// ---------------- Google Cloud TTS: 진폭 기반 립싱크 ----------------

export class GoogleProvider implements TTSProvider {
  readonly id = 'google' as const;
  constructor(private secrets: SecretReader) {}

  voiceKey(s: TTSSettings): string {
    return `${s.googleVoice}|p${s.pitch}`;
  }

  isConfigured(): { ok: boolean; reason?: string } {
    if (!this.secrets.get('googleKey')) return { ok: false, reason: 'Google Cloud API 키가 없습니다.' };
    return { ok: true };
  }

  async synthesize(req: TTSRequest, signal?: AbortSignal): Promise<TTSResult> {
    const s = req.settings;
    const res = await fetchOrNetworkError(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(this.secrets.get('googleKey'))}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text: req.text },
          voice: { languageCode: 'ko-KR', name: s.googleVoice },
          audioConfig: {
            audioEncoding: 'LINEAR16',
            sampleRateHertz: 24000,
            speakingRate: Math.max(0.25, 1 + req.rate / 100),
            pitch: (s.pitch / 50) * 6,
          },
        }),
        signal,
      },
    );
    if (!res.ok) throw await httpError(res, 'Google TTS');
    const json = (await res.json()) as { audioContent: string };
    const audio = Buffer.from(json.audioContent, 'base64');
    return { audio, mime: 'audio/wav', visemes: [], words: [], durationMs: wavDurationMs(audio), lipsync: 'amplitude' };
  }

  async listVoices(): Promise<VoiceOption[]> {
    const res = await fetchOrNetworkError(
      `https://texttospeech.googleapis.com/v1/voices?languageCode=ko-KR&key=${encodeURIComponent(this.secrets.get('googleKey'))}`,
      {},
    );
    if (!res.ok) throw await httpError(res, 'Google TTS');
    const json = (await res.json()) as { voices: { name: string; ssmlGender: string }[] };
    return json.voices.map((v) => ({ id: v.name, label: `${v.name} (${v.ssmlGender === 'FEMALE' ? '여성' : v.ssmlGender})` }));
  }
}

// ---------------- Naver CLOVA Voice: 진폭 기반 립싱크 ----------------

export class ClovaProvider implements TTSProvider {
  readonly id = 'clova' as const;
  constructor(private secrets: SecretReader) {}

  voiceKey(s: TTSSettings): string {
    return `${s.clovaSpeaker}|p${s.pitch}`;
  }

  isConfigured(): { ok: boolean; reason?: string } {
    if (!this.secrets.get('clovaId') || !this.secrets.get('clovaSecret'))
      return { ok: false, reason: 'CLOVA Client ID/Secret 이 없습니다.' };
    return { ok: true };
  }

  async synthesize(req: TTSRequest, signal?: AbortSignal): Promise<TTSResult> {
    const s = req.settings;
    const form = new URLSearchParams({
      speaker: s.clovaSpeaker,
      text: req.text,
      volume: '0',
      // CLOVA: -5(빠름) ~ 5(느림)
      speed: String(Math.max(-5, Math.min(5, Math.round(-req.rate / 10)))),
      pitch: String(Math.max(-5, Math.min(5, Math.round(-s.pitch / 10)))),
      format: 'wav',
      'sampling-rate': '24000',
    });
    const res = await fetchOrNetworkError('https://naveropenapi.apigw.ntruss.com/tts-premium/v1/tts', {
      method: 'POST',
      headers: {
        'X-NCP-APIGW-API-KEY-ID': this.secrets.get('clovaId'),
        'X-NCP-APIGW-API-KEY': this.secrets.get('clovaSecret'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal,
    });
    if (!res.ok) throw await httpError(res, 'CLOVA Voice');
    const audio = Buffer.from(await res.arrayBuffer());
    return { audio, mime: 'audio/wav', visemes: [], words: [], durationMs: wavDurationMs(audio), lipsync: 'amplitude' };
  }

  async listVoices(): Promise<VoiceOption[]> {
    return [
      ['vyuna', '유나 (여성)'],
      ['vara', '아라 (여성)'],
      ['vgoeun', '고은 (여성)'],
      ['nara', '아라(기본) (여성)'],
      ['nminseo', '민서 (여성)'],
      ['vdain', '다인 (여성)'],
      ['nkyunglee', '경리 (여성)'],
    ].map(([id, label]) => ({ id, label }));
  }
}
