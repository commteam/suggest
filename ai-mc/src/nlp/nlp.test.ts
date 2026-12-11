import { describe, expect, it } from 'vitest';
import { parseScript, extractTags } from './script';
import { GesturePlanner } from './planner';
import { analyzeSentence } from './rules';

describe('parseScript', () => {
  it('splits Korean sentences and keeps decimals', () => {
    const s = parseScript('안녕하십니까. 오늘 성장률은 3.5%입니다! 다음 순서는?');
    expect(s.map((x) => x.text)).toEqual(['안녕하십니까.', '오늘 성장률은 3.5%입니다!', '다음 순서는?']);
  });

  it('extracts manual tags and anchors gestures', () => {
    const s = parseScript('[emotion:밝음]여러분 반갑습니다. 이제 [gesture:소개]대표이사님을 모시겠습니다.[pause:800] 감사합니다.');
    expect(s).toHaveLength(3);
    expect(s[0].manualEmotion).toBe('bright');
    expect(s[1].manualEmotion).toBe('bright');
    expect(s[1].manualGestures).toEqual([{ gesture: 'introduce', charIndex: 3 }]);
    expect(s[1].text.slice(3)).toMatch(/^대표이사님/);
    expect(s[1].pauseAfterMs).toBe(800);
  });

  it('tag between sentences goes to the next sentence', () => {
    const s = parseScript('첫 문장입니다. [gesture:박수] 둘째 문장입니다.');
    expect(s[0].manualGestures).toHaveLength(0);
    expect(s[1].manualGestures[0]).toEqual({ gesture: 'applause', charIndex: 0 });
  });

  it('leading pause and newline splits', () => {
    const s = parseScript('[pause:1000]제목\n본문 내용입니다');
    expect(s.map((x) => x.text)).toEqual(['제목', '본문 내용입니다']);
    expect(s[0].pauseBeforeMs).toBe(1000);
  });

  it('extractTags removes all tags', () => {
    expect(extractTags('a[gesture:인사]b[pause:3]c').clean).toBe('abc');
  });
});

describe('rules', () => {
  it('detects gestures by keyword', () => {
    expect(analyzeSentence('큰 박수로 맞이해 주시기 바랍니다.').candidates.map((c) => c.gesture)).toContain('applause');
    expect(analyzeSentence('참석해 주셔서 감사합니다.').emotion).toBe('grateful');
    expect(analyzeSentence('비상구 위치를 안내해 드리겠습니다. 안전에 유의해 주세요.').emotion).toBe('serious');
  });
});

describe('GesturePlanner', () => {
  it('never repeats the same gesture consecutively', () => {
    const p = new GesturePlanner();
    const text = Array.from({ length: 12 }, () => '정말 감사합니다.').join(' ');
    let i = 0;
    const plans = p.plan(text, { density: 1, random: () => ((i++ * 0.37) % 1) * 0.5 });
    const seq = plans.flatMap((c) => c.gestures.map((g) => g.gesture));
    for (let k = 1; k < seq.length; k++) expect(seq[k]).not.toBe(seq[k - 1]);
  });

  it('manual tags override automatic choice', () => {
    const p = new GesturePlanner();
    const plans = p.plan('[gesture:환영]감사합니다.', { density: 1, random: () => 0 });
    expect(plans[0].gestures).toEqual([expect.objectContaining({ gesture: 'welcome', manual: true })]);
  });

  it('density 0 keeps most sentences calm', () => {
    const p = new GesturePlanner();
    const plans = p.plan('오늘 행사는 세 부분으로 진행됩니다. 자리에 앉아 주십시오. 잠시 후 시작합니다.', {
      density: 0,
      random: () => 0.99,
    });
    expect(plans.every((c) => c.gestures.length === 0)).toBe(true);
  });
});
