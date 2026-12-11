// 문장 목록 → 발화 계획(ChunkPlan[]). 제스처 밀도·반복 방지 규칙을 여기서 적용한다.

import type { ChunkPlan, Emotion, GestureCue, GestureId, SentenceAnalysis } from '@shared/types';
import { parseScript, type ParsedSentence } from './script';
import { analyzeSentence, locateWords, type GestureCandidate } from './rules';

export interface PlanOptions {
  /** 0~1 */
  density: number;
  /** 큐시트 항목 단위 수동 지정 (인라인 태그보다 약함, 자동 판단보다 강함) */
  defaultEmotion?: Emotion | '';
  firstGesture?: GestureId | '';
  /** Claude 분석 결과 (문장 텍스트로 매칭) */
  analysis?: SentenceAnalysis[] | null;
  random?: () => number;
}

const BIG: ReadonlySet<GestureId> = new Set(['bow_light', 'bow_formal', 'welcome', 'introduce', 'applause', 'thanks', 'enumerate', 'closing']);

/** 발화 사이에도 직전 제스처를 기억해서 같은 동작이 이어지지 않게 한다. */
export class GesturePlanner {
  private lastGesture: GestureId | null = null;
  private sinceBig = 3;

  reset(): void {
    this.lastGesture = null;
    this.sinceBig = 3;
  }

  plan(raw: string, opts: PlanOptions): ChunkPlan[] {
    return this.planParsed(parseScript(raw), opts);
  }

  planParsed(sentences: ParsedSentence[], opts: PlanOptions): ChunkPlan[] {
    const rnd = opts.random ?? Math.random;
    const density = Math.max(0, Math.min(1, opts.density));
    const analysisMap = new Map<string, SentenceAnalysis>();
    for (const a of opts.analysis ?? []) analysisMap.set(normalize(a.sentence), a);

    const plans: ChunkPlan[] = [];
    sentences.forEach((s, i) => {
      const rule = analyzeSentence(s.text);
      const ai = analysisMap.get(normalize(s.text));
      let emphasis = rule.emphasis;
      if (ai && ai.emphasis_words.length) emphasis = locateWords(s.text, ai.emphasis_words);

      // ----- 감정: 인라인 태그 > 큐 항목 지정 > Claude > 규칙 > 기본
      let emotion: Emotion = 'neutral';
      let manualEmotion = false;
      if (s.manualEmotion) ((emotion = s.manualEmotion), (manualEmotion = true));
      else if (opts.defaultEmotion) ((emotion = opts.defaultEmotion), (manualEmotion = true));
      else if (ai) emotion = ai.emotion;
      else if (rule.emotion) emotion = rule.emotion;

      // ----- 제스처
      const gestures: GestureCue[] = [];
      const manual = s.manualGestures.filter((g) => g.gesture !== 'none') as { gesture: GestureId; charIndex: number }[];
      const suppressed = s.manualGestures.some((g) => g.gesture === 'none');
      if (i === 0 && opts.firstGesture && !manual.length) manual.push({ gesture: opts.firstGesture, charIndex: 0 });

      if (manual.length) {
        for (const g of manual) gestures.push({ gesture: g.gesture, charIndex: g.charIndex, manual: true, side: this.side(g.gesture, rnd) });
      } else if (!suppressed && s.text) {
        let candidates: GestureCandidate[] = rule.candidates;
        if (ai) {
          candidates =
            ai.gesture === 'none'
              ? []
              : [{ gesture: ai.gesture, charIndex: findAnchor(s.text, ai.gesture, rule.candidates, emphasis), priority: 3 }];
        }
        const chosen = this.choose(candidates, s.text, emphasis, density, rnd);
        if (chosen) gestures.push(chosen);
      }

      for (const g of gestures) {
        if (BIG.has(g.gesture)) this.sinceBig = 0;
        else this.sinceBig++;
        this.lastGesture = g.gesture;
      }
      if (!gestures.length) this.sinceBig++;

      plans.push({
        text: s.text,
        emotion,
        manualEmotion,
        gestures,
        emphasis,
        pauseBeforeMs: s.pauseBeforeMs,
        pauseAfterMs: s.pauseAfterMs,
      });
    });
    return plans;
  }

  private side(g: GestureId, rnd: () => number): 'left' | 'right' | undefined {
    if (g === 'introduce' || g === 'beat') return rnd() < 0.5 ? 'left' : 'right';
    return undefined;
  }

  private choose(
    candidates: GestureCandidate[],
    text: string,
    emphasis: { charIndex: number; length: number }[],
    density: number,
    rnd: () => number,
  ): GestureCue | null {
    const sorted = [...candidates]
      .filter((c) => c.gesture !== this.lastGesture) // 같은 제스처 연속 금지
      .sort((a, b) => b.priority - a.priority || a.charIndex - b.charIndex);

    for (const c of sorted) {
      let p: number;
      if (c.priority >= 4) p = 0.85 + 0.15 * density;
      else if (c.priority === 3) p = 0.45 + 0.5 * density;
      else if (c.priority === 2) p = 0.25 + 0.5 * density;
      else p = 0.15 + 0.45 * density;
      // 큰 제스처 직후에는 한 박자 쉬기
      if (BIG.has(c.gesture) && this.sinceBig === 0) p *= c.priority >= 4 ? 0.8 : 0.4;
      if (c.gesture === 'beat' && this.sinceBig === 0) p *= 0.5;
      if (rnd() < p) return { gesture: c.gesture, charIndex: c.charIndex, side: this.side(c.gesture, rnd) };
      // 높은 우선순위 후보를 건너뛰었으면 낮은 후보로 내려가지 않는다(과한 동작 방지)
      if (c.priority >= 3) return null;
    }
    // 아무 후보가 없는 긴 문장: 가끔 비트 제스처로 리듬을 준다
    if (!sorted.length && text.length > 24 && this.sinceBig >= 1 && this.lastGesture !== 'beat') {
      if (rnd() < 0.3 * density) {
        const at = emphasis[0]?.charIndex ?? Math.floor(text.length * (0.2 + rnd() * 0.3));
        return { gesture: 'beat', charIndex: at, side: rnd() < 0.5 ? 'left' : 'right' };
      }
    }
    return null;
  }
}

function normalize(s: string): string {
  return s.replace(/\s+/g, '').replace(/[.!?…。！？,，]/g, '');
}

function findAnchor(
  text: string,
  gesture: GestureId,
  ruleCandidates: GestureCandidate[],
  emphasis: { charIndex: number }[],
): number {
  const same = ruleCandidates.find((c) => c.gesture === gesture);
  if (same) return same.charIndex;
  if (gesture === 'beat' && emphasis.length) return emphasis[0].charIndex;
  return Math.min(Math.floor(text.length * 0.15), 12);
}
