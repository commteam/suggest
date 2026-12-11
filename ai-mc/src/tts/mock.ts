// 테스트용 가상 음성: API 키 없이 립싱크·제스처 파이프라인을 점검하기 위한 합성음.
// 한글을 분해해 viseme 타임라인을 만들고, 모음별 포먼트로 "웅얼거리는" 음성을 만든다.

import type { TTSSettings, WordMark } from '@shared/types';
import type { TTSProvider, TTSRequest, TTSResult } from './types';
import { charToVisemes, visemesFromCharTimings } from './hangulVisemes';
import { encodeWavPcm16 } from './wav';

const SR = 24000;

// viseme ID → (F1, F2, 음량)
const FORMANTS: Record<number, [number, number, number]> = {
  0: [0, 0, 0],
  1: [620, 1200, 1],
  2: [820, 1300, 1],
  3: [600, 900, 1],
  4: [520, 1850, 0.95],
  5: [480, 1350, 0.9],
  6: [310, 2300, 0.85],
  7: [340, 800, 0.85],
  8: [460, 850, 0.95],
  9: [700, 1100, 1],
  10: [500, 1000, 0.95],
  11: [700, 1600, 1],
  12: [600, 1500, 0.35],
  13: [420, 1300, 0.6],
  14: [380, 1500, 0.6],
  15: [0, 0, 0.25],
  16: [0, 0, 0.25],
  17: [400, 1500, 0.4],
  18: [0, 0, 0.2],
  19: [400, 1600, 0.45],
  20: [380, 1900, 0.35],
  21: [250, 900, 0.15],
};

export class MockProvider implements TTSProvider {
  readonly id = 'mock' as const;

  voiceKey(s: TTSSettings): string {
    return `mock|p${s.pitch}`;
  }

  isConfigured(): { ok: boolean } {
    return { ok: true };
  }

  async synthesize(req: TTSRequest): Promise<TTSResult> {
    const speed = Math.max(0.5, 1 + req.rate / 100);
    const syll = 150 / speed;
    const chars = [...req.text];
    const starts: number[] = [];
    const ends: number[] = [];
    let t = 120;
    for (const ch of chars) {
      starts.push(t);
      let d: number;
      if (/\s/.test(ch)) d = 70 / speed;
      else if (/[.!?…。]/.test(ch)) d = 320 / speed;
      else if (/[,，]/.test(ch)) d = 200 / speed;
      else if (charToVisemes(ch).length) d = syll * (0.85 + Math.random() * 0.3);
      else d = 40;
      t += d;
      ends.push(t);
    }
    const total = t + 150;
    const visemes = visemesFromCharTimings(chars, starts, ends);
    const words: WordMark[] = [];
    for (const m of req.text.matchAll(/\S+/g)) {
      const i = m.index ?? 0;
      const j = i + m[0].length - 1;
      words.push({ t: starts[i], dur: ends[j] - starts[i], charIndex: i, length: m[0].length, text: m[0] });
    }
    const samples = render(visemes, total, 200 * (1 + req.settings.pitch / 100));
    return {
      audio: encodeWavPcm16(samples, SR),
      mime: 'audio/wav',
      visemes,
      words,
      durationMs: (samples.length / SR) * 1000,
      lipsync: 'viseme',
    };
  }
}

function render(visemes: { t: number; id: number }[], totalMs: number, baseF0: number): Float32Array {
  const n = Math.ceil((totalMs / 1000) * SR);
  const out = new Float32Array(n);
  const H = 18;
  const phase = new Float64Array(H + 1);
  const block = 120;
  let vi = 0;
  let f1 = 0;
  let f2 = 0;
  let amp = 0;
  let noise = 0;
  for (let b = 0; b < n; b += block) {
    const ms = (b / SR) * 1000;
    while (vi + 1 < visemes.length && visemes[vi + 1].t <= ms) vi++;
    const [tf1, tf2, ta] = FORMANTS[visemes[vi]?.id ?? 0] ?? [0, 0, 0];
    const fricative = [15, 16, 18].includes(visemes[vi]?.id ?? 0);
    // 부드러운 전환
    f1 += ((tf1 || f1) - f1) * 0.35;
    f2 += ((tf2 || f2) - f2) * 0.35;
    amp += (ta * (fricative ? 0.2 : 1) - amp) * 0.3;
    noise += ((fricative ? 0.08 : 0) - noise) * 0.4;
    // 문장 끝으로 갈수록 살짝 내려가는 억양
    const f0 = baseF0 * (1.05 - 0.15 * (ms / totalMs)) * (1 + 0.03 * Math.sin(ms / 90));
    const weights: number[] = [];
    for (let h = 1; h <= H; h++) {
      const f = h * f0;
      const w =
        Math.exp(-(((f - f1) / 110) ** 2)) + 0.6 * Math.exp(-(((f - f2) / 160) ** 2)) + 0.12 * Math.exp(-(((f - 2800) / 300) ** 2));
      weights.push((w / h ** 0.3) * 0.12);
    }
    const end = Math.min(n, b + block);
    for (let i = b; i < end; i++) {
      let v = 0;
      for (let h = 1; h <= H; h++) {
        phase[h] += (2 * Math.PI * h * f0) / SR;
        v += weights[h - 1] * Math.sin(phase[h]);
      }
      out[i] = v * amp + (Math.random() * 2 - 1) * noise;
    }
  }
  // 앞뒤 페이드
  for (let i = 0; i < Math.min(240, n); i++) {
    out[i] *= i / 240;
    out[n - 1 - i] *= i / 240;
  }
  return out;
}
