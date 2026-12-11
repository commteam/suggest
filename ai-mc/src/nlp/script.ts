// 대사 원문 → 문장 단위 분리 + 수동 태그([gesture:소개] [emotion:밝음] [pause:500]) 해석

import type { Emotion, GestureId } from '@shared/types';

export interface ParsedSentence {
  /** 태그를 뺀 문장 */
  text: string;
  manualEmotion: Emotion | null;
  /** 'none' 은 이 문장에 자동 제스처를 넣지 말라는 뜻 */
  manualGestures: { gesture: GestureId | 'none'; charIndex: number }[];
  pauseBeforeMs: number;
  pauseAfterMs: number;
}

const GESTURE_ALIASES: Record<string, GestureId | 'none'> = {
  인사: 'bow_light',
  목례: 'bow_light',
  가벼운인사: 'bow_light',
  가벼운목례: 'bow_light',
  정중한인사: 'bow_formal',
  큰인사: 'bow_formal',
  정중: 'bow_formal',
  환영: 'welcome',
  소개: 'introduce',
  가리키기: 'introduce',
  강조: 'beat',
  비트: 'beat',
  박수: 'applause',
  박수유도: 'applause',
  감사: 'thanks',
  열거: 'enumerate',
  설명: 'enumerate',
  마무리: 'closing',
  없음: 'none',
  none: 'none',
};

const EMOTION_ALIASES: Record<string, Emotion> = {
  기본: 'neutral',
  중립: 'neutral',
  미소: 'neutral',
  밝음: 'bright',
  밝게: 'bright',
  기쁨: 'bright',
  진지: 'serious',
  진지함: 'serious',
  차분: 'serious',
  감사: 'grateful',
  놀람: 'surprised',
};

export function resolveGestureName(raw: string): GestureId | 'none' | null {
  const key = raw.replace(/\s+/g, '').toLowerCase();
  if (key in GESTURE_ALIASES) return GESTURE_ALIASES[key];
  const ids = ['bow_light', 'bow_formal', 'welcome', 'introduce', 'beat', 'applause', 'thanks', 'enumerate', 'closing'];
  return ids.includes(key) ? (key as GestureId) : null;
}

export function resolveEmotionName(raw: string): Emotion | null {
  const key = raw.replace(/\s+/g, '').toLowerCase();
  if (key in EMOTION_ALIASES) return EMOTION_ALIASES[key];
  const ids = ['neutral', 'bright', 'serious', 'grateful', 'surprised'];
  return ids.includes(key) ? (key as Emotion) : null;
}

const TAG_RE = /\[\s*(gesture|제스처|동작|emotion|감정|표정|pause|쉼|멈춤)\s*[:：]\s*([^\]]*?)\s*\]/gi;

interface Marker {
  pos: number;
  kind: 'gesture' | 'emotion' | 'pause';
  value: string;
}

/** 태그를 제거한 문자열과, 그 문자열 기준 태그 위치를 돌려준다. */
export function extractTags(raw: string): { clean: string; markers: Marker[] } {
  let clean = '';
  const markers: Marker[] = [];
  let last = 0;
  for (const m of raw.matchAll(TAG_RE)) {
    clean += raw.slice(last, m.index);
    const k = m[1].toLowerCase();
    const kind: Marker['kind'] =
      k === 'gesture' || k === '제스처' || k === '동작'
        ? 'gesture'
        : k === 'emotion' || k === '감정' || k === '표정'
          ? 'emotion'
          : 'pause';
    markers.push({ pos: clean.length, kind, value: m[2] });
    last = (m.index ?? 0) + m[0].length;
  }
  clean += raw.slice(last);
  return { clean, markers };
}

/** 문장 경계 위치(다음 문장 시작 offset) 목록 */
function sentenceRanges(clean: string, hardBreaks: number[]): { start: number; end: number }[] {
  const cuts = new Set<number>(hardBreaks);
  // 마침표류 + (닫는 따옴표/괄호) + 공백 → 경계. 숫자 사이 마침표(3.5)는 공백이 없으므로 걸리지 않는다.
  const re = /[.!?…。！？]+["'”’)\]」』]*(?=\s|$)|\n+/g;
  for (const m of clean.matchAll(re)) cuts.add((m.index ?? 0) + m[0].length);
  cuts.add(clean.length);
  const sorted = [...cuts].filter((c) => c > 0 && c <= clean.length).sort((a, b) => a - b);
  const ranges: { start: number; end: number }[] = [];
  let start = 0;
  for (const c of sorted) {
    if (c <= start) continue;
    ranges.push({ start, end: c });
    start = c;
  }
  if (start < clean.length) ranges.push({ start, end: clean.length });
  return ranges;
}

const MAX_SENTENCE = 110;

/** 너무 긴 문장은 쉼표 위치에서 나눠 첫 음성까지의 지연을 줄인다 */
function splitLong(range: { start: number; end: number }, clean: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let s = range.start;
  while (range.end - s > MAX_SENTENCE) {
    const window = clean.slice(s, s + MAX_SENTENCE);
    const idx = Math.max(window.lastIndexOf(', '), window.lastIndexOf('， '), window.lastIndexOf(','));
    if (idx < 30) break;
    out.push({ start: s, end: s + idx + 1 });
    s = s + idx + 1;
  }
  out.push({ start: s, end: range.end });
  return out;
}

export function parseScript(raw: string): ParsedSentence[] {
  const { clean, markers } = extractTags(raw.replace(/\r\n?/g, '\n'));
  const pauseMarkers = markers.filter((m) => m.kind === 'pause');
  const ranges = sentenceRanges(
    clean,
    pauseMarkers.map((m) => m.pos),
  ).flatMap((r) => splitLong(r, clean));

  const sentences: (ParsedSentence & { start: number; end: number; lead: number })[] = [];
  let leadingPause = 0;
  for (const r of ranges) {
    const slice = clean.slice(r.start, r.end);
    const lead = slice.length - slice.trimStart().length;
    const text = slice.trim().replace(/\s+/g, ' ');
    sentences.push({
      text,
      manualEmotion: null,
      manualGestures: [],
      pauseBeforeMs: 0,
      pauseAfterMs: 0,
      start: r.start,
      end: r.end,
      lead,
    });
  }

  const findSentence = (pos: number): number => {
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i];
      if (pos >= s.start && pos < s.end) {
        // 태그가 문장 끝 공백 뒤(다음 문장 바로 앞)에 있으면 다음 문장으로
        const before = clean.slice(s.start, pos);
        if (before.trim().length === s.text.length && i + 1 < sentences.length && s.text.length > 0) {
          const rest = clean.slice(pos, s.end);
          if (rest.trim().length === 0) return i + 1;
        }
        return i;
      }
    }
    return sentences.length - 1;
  };

  // 감정 태그는 그 문장부터 다음 감정 태그 전까지 유지
  const emotionAt: (Emotion | null)[] = sentences.map(() => null);
  for (const m of markers) {
    if (m.kind === 'pause') {
      const ms = Math.max(0, Math.min(10000, parseInt(m.value, 10) || 0));
      const idx = sentences.findIndex((s) => s.end === m.pos);
      if (m.pos === 0 || sentences.length === 0) leadingPause += ms;
      else if (idx >= 0) sentences[idx].pauseAfterMs += ms;
      else {
        const i = findSentence(m.pos);
        if (i >= 0) sentences[i].pauseAfterMs += ms;
      }
      continue;
    }
    if (sentences.length === 0) continue;
    const i = Math.max(0, findSentence(m.pos));
    const s = sentences[i];
    if (m.kind === 'emotion') {
      const e = resolveEmotionName(m.value);
      if (e) emotionAt[i] = e;
    } else {
      const g = resolveGestureName(m.value);
      if (g) {
        const local = Math.max(0, Math.min(s.text.length, m.pos - s.start - s.lead));
        s.manualGestures.push({ gesture: g, charIndex: local });
      }
    }
  }
  let current: Emotion | null = null;
  for (let i = 0; i < sentences.length; i++) {
    if (emotionAt[i]) current = emotionAt[i];
    sentences[i].manualEmotion = current;
  }

  // 빈 문장(태그만 있던 자리)은 쉼으로 흡수
  const out: ParsedSentence[] = [];
  let carryBefore = leadingPause;
  for (const s of sentences) {
    if (!/[\p{L}\p{N}]/u.test(s.text)) {
      if (out.length) out[out.length - 1].pauseAfterMs += s.pauseAfterMs;
      else carryBefore += s.pauseAfterMs;
      continue;
    }
    out.push({
      text: s.text,
      manualEmotion: s.manualEmotion,
      manualGestures: s.manualGestures,
      pauseBeforeMs: carryBefore,
      pauseAfterMs: s.pauseAfterMs,
    });
    carryBefore = 0;
  }
  if (out.length === 0 && carryBefore > 0) {
    out.push({ text: '', manualEmotion: null, manualGestures: [], pauseBeforeMs: carryBefore, pauseAfterMs: 0 });
  }
  return out;
}

/** 큐시트 분석 캐시용 간단 해시 (FNV-1a) */
export function textHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
