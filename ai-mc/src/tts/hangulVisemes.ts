// 한글 음절 → Azure/SAPI viseme ID 근사 변환.
// viseme 이벤트를 주지 않는 공급자(ElevenLabs 글자 타임스탬프, 테스트 음성)에 사용한다.

import type { Viseme } from '@shared/types';

const SBASE = 0xac00;
const L_COUNT = 19;
const V_COUNT = 21;
const T_COUNT = 28;

// 초성 19자: ㄱ ㄲ ㄴ ㄷ ㄸ ㄹ ㅁ ㅂ ㅃ ㅅ ㅆ ㅇ ㅈ ㅉ ㅊ ㅋ ㅌ ㅍ ㅎ
const INITIAL: (number | null)[] = [20, 20, 19, 19, 19, 14, 21, 21, 21, 15, 15, null, 16, 16, 16, 20, 19, 21, 12];
// 중성 21자: ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅘ ㅙ ㅚ ㅛ ㅜ ㅝ ㅞ ㅟ ㅠ ㅡ ㅢ ㅣ
const VOWEL: number[][] = [
  [2], [4], [6, 2], [6, 4], [1], [4], [6, 1], [6, 4], [8], [7, 2], [7, 4], [7, 4], [6, 8], [7], [7, 1], [7, 4], [7, 6], [6, 7], [6], [6, 6], [6],
];
// 종성 28자(0=없음): ㄱ ㄲ ㄳ ㄴ ㄵ ㄶ ㄷ ㄹ ㄺ ㄻ ㄼ ㄽ ㄾ ㄿ ㅀ ㅁ ㅂ ㅄ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ
const FINAL: (number | null)[] = [
  null, 20, 20, 20, 19, 19, 19, 19, 14, 20, 21, 14, 14, 14, 21, 14, 21, 21, 21, 19, 19, 20, 19, 19, 20, 19, 21, 19,
];

const LATIN: Record<string, number> = {
  a: 2, e: 4, i: 6, o: 8, u: 7, y: 6, w: 7, b: 21, p: 21, m: 21, f: 18, v: 18, s: 15, z: 15, c: 15, t: 19, d: 19, n: 19,
  l: 14, r: 13, k: 20, g: 20, q: 20, h: 12, j: 16, x: 15,
};

/** 한 글자를 (상대 시간 비율, viseme) 목록으로 변환. 빈 배열이면 무음/구두점 */
export function charToVisemes(ch: string): { at: number; id: number }[] {
  const code = ch.charCodeAt(0);
  if (code >= SBASE && code < SBASE + L_COUNT * V_COUNT * T_COUNT) {
    const s = code - SBASE;
    const l = Math.floor(s / (V_COUNT * T_COUNT));
    const v = Math.floor((s % (V_COUNT * T_COUNT)) / T_COUNT);
    const t = s % T_COUNT;
    const out: { at: number; id: number }[] = [];
    const init = INITIAL[l];
    const fin = FINAL[t];
    let cursor = 0;
    if (init !== null) {
      out.push({ at: 0, id: init });
      cursor = 0.22;
    }
    const vs = VOWEL[v];
    const vEnd = fin !== null ? 0.8 : 1;
    vs.forEach((id, i) => out.push({ at: cursor + ((vEnd - cursor) * i) / vs.length, id }));
    if (fin !== null) out.push({ at: 0.8, id: fin });
    return out;
  }
  const lower = ch.toLowerCase();
  if (lower in LATIN) return [{ at: 0, id: LATIN[lower] }];
  if (/[0-9]/.test(ch)) return [{ at: 0, id: 1 }];
  return [];
}

/** 글자별 시작/끝 시간(ms)으로 viseme 타임라인 생성 */
export function visemesFromCharTimings(chars: string[], startsMs: number[], endsMs: number[]): Viseme[] {
  const out: Viseme[] = [{ t: 0, id: 0 }];
  for (let i = 0; i < chars.length; i++) {
    const vs = charToVisemes(chars[i]);
    const s = startsMs[i];
    const e = Math.max(s + 1, endsMs[i]);
    if (!vs.length) {
      if (/[\s.,!?…。，！？]/.test(chars[i]) && e - s > 120) out.push({ t: s, id: 0 });
      continue;
    }
    for (const v of vs) out.push({ t: Math.round(s + (e - s) * v.at), id: v.id });
  }
  out.push({ t: Math.round(endsMs[endsMs.length - 1] ?? 0), id: 0 });
  return out.sort((a, b) => a.t - b.t);
}

export function isHangulSyllable(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= SBASE && c <= 0xd7a3;
}
