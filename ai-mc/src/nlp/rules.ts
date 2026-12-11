// 규칙 기반 감정/제스처 판단 (오프라인에서 항상 동작)

import type { Emotion, GestureId } from '@shared/types';

export interface GestureCandidate {
  gesture: GestureId;
  charIndex: number;
  /** 높을수록 우선. 4=거의 항상, 1=가끔 */
  priority: number;
}

export interface SentenceRuleResult {
  emotion: Emotion | null;
  candidates: GestureCandidate[];
  emphasis: { charIndex: number; length: number }[];
}

interface Rule {
  re: RegExp;
  gesture?: GestureId;
  priority?: number;
  emotion?: Emotion;
}

const RULES: Rule[] = [
  { re: /안녕하십니까|안녕하세요|반갑습니다|반갑게/g, gesture: 'bow_light', priority: 3, emotion: 'bright' },
  { re: /인사\s*(?:드립니다|드리겠습니다|올립니다|올리겠습니다)/g, gesture: 'bow_formal', priority: 3, emotion: 'bright' },
  { re: /환영합니다|환영의|환영하|어서\s*오십시오|오신\s*것을/g, gesture: 'welcome', priority: 3, emotion: 'bright' },
  {
    re: /소개합니다|소개하겠습니다|소개해\s*드리|소개를\s*드리|모시겠습니다|모시도록|모셔\s*(?:보|주)|나와\s*주시|올라와\s*주시|무대로|맞이해/g,
    gesture: 'introduce',
    priority: 3,
  },
  { re: /박수/g, gesture: 'applause', priority: 4, emotion: 'bright' },
  { re: /감사합니다|감사드립니다|감사의|감사하|고맙습니다|고마운/g, gesture: 'thanks', priority: 3, emotion: 'grateful' },
  {
    re: /첫째|둘째|셋째|넷째|첫\s*번째|두\s*번째|세\s*번째|네\s*번째|다음으로|마지막으로|먼저/g,
    gesture: 'enumerate',
    priority: 2,
  },
  {
    re: /이상으로|마치겠습니다|마치도록|마칩니다|폐회|폐막|끝으로|모두\s*마쳤|마무리/g,
    gesture: 'closing',
    priority: 3,
    emotion: 'grateful',
  },
  { re: /축하/g, gesture: 'beat', priority: 1, emotion: 'bright' },
  { re: /놀랍게도|놀라운|깜짝|세상에/g, emotion: 'surprised' },
  { re: /주의|안전|유의|금지|삼가|비상|대피|엄숙|묵념|애도/g, emotion: 'serious' },
];

const EMPHASIS_RE =
  /(?:정말|매우|아주|가장|최고의?|최초의?|반드시|꼭|특히|바로|무려|드디어|함께|모두|중요한?|새로운|역대)/g;

export function analyzeSentence(text: string): SentenceRuleResult {
  const candidates: GestureCandidate[] = [];
  const emotionVotes = new Map<Emotion, number>();
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    const m = rule.re.exec(text);
    if (!m) continue;
    if (rule.gesture) candidates.push({ gesture: rule.gesture, charIndex: m.index, priority: rule.priority ?? 1 });
    if (rule.emotion) emotionVotes.set(rule.emotion, (emotionVotes.get(rule.emotion) ?? 0) + 1);
  }

  const emphasis: { charIndex: number; length: number }[] = [];
  EMPHASIS_RE.lastIndex = 0;
  for (const m of text.matchAll(EMPHASIS_RE)) emphasis.push({ charIndex: m.index ?? 0, length: m[0].length });
  // 따옴표로 감싼 말, 큰 숫자도 강조 후보
  for (const m of text.matchAll(/["“‘'「『]([^"”’'」』]{1,20})["”’'」』]/g))
    emphasis.push({ charIndex: (m.index ?? 0) + 1, length: m[1].length });

  const exclaim = /!\s*$|！\s*$/.test(text);
  if (exclaim) {
    emotionVotes.set('bright', (emotionVotes.get('bright') ?? 0) + 1);
    const at = emphasis[0]?.charIndex ?? Math.floor(text.length * 0.3);
    candidates.push({ gesture: 'beat', charIndex: at, priority: 1 });
  } else if (emphasis.length && !candidates.some((c) => c.gesture === 'beat')) {
    candidates.push({ gesture: 'beat', charIndex: emphasis[0].charIndex, priority: 1 });
  }

  let emotion: Emotion | null = null;
  // 진지함은 다른 감정보다 우선 (안전 안내 중 밝은 표정 방지)
  if (emotionVotes.has('serious')) emotion = 'serious';
  else if (emotionVotes.has('surprised')) emotion = 'surprised';
  else {
    let best = 0;
    for (const [e, n] of emotionVotes) if (n > best) ((best = n), (emotion = e));
  }

  emphasis.sort((a, b) => a.charIndex - b.charIndex);
  return { emotion, candidates, emphasis };
}

/** Claude 분석의 강조 단어를 문장 내 위치로 변환 */
export function locateWords(text: string, words: string[]): { charIndex: number; length: number }[] {
  const out: { charIndex: number; length: number }[] = [];
  for (const w of words) {
    const word = w.trim();
    if (!word) continue;
    const idx = text.indexOf(word);
    if (idx >= 0) out.push({ charIndex: idx, length: word.length });
  }
  return out.sort((a, b) => a.charIndex - b.charIndex);
}
