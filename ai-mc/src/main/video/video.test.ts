import { describe, expect, it } from 'vitest';
import { buildWav, joinAudio, parseWav, silentWav } from './audio';
import { dominantEmotion, heygenMotionPrompt, motionFromPlans } from './motion';
import { DEFAULT_SETTINGS, mergeSettings } from '../../shared/defaults';
import type { ChunkPlan } from '../../shared/types';

const fmt = { sampleRate: 24000, channels: 1, bitsPerSample: 16 };
const tone = (ms: number) => buildWav(fmt, Buffer.alloc(Math.round((24000 * ms) / 1000) * 2, 1));

describe('joinAudio', () => {
  it('WAV 문장들을 쉼과 꼬리 무음까지 넣어 하나로 잇는다', () => {
    const j = joinAudio([
      { audio: tone(1000), mime: 'audio/wav', pauseBeforeMs: 0 },
      { audio: tone(500), mime: 'audio/wav', pauseBeforeMs: 400 },
    ], 300);
    expect(j.mime).toBe('audio/wav');
    expect(Math.round(j.durationMs)).toBe(2200);
    const w = parseWav(j.audio)!;
    expect(w.sampleRate).toBe(24000);
    // 1초 뒤(쉼 구간)는 무음
    expect(w.data.readInt16LE(24000 * 2 + 100)).toBe(0);
  });

  it('형식이 다른 WAV 는 거부한다', () => {
    const other = buildWav({ sampleRate: 16000, channels: 1, bitsPerSample: 16 }, Buffer.alloc(3200));
    expect(() => joinAudio([{ audio: tone(100), mime: 'audio/wav', pauseBeforeMs: 0 }, { audio: other, mime: 'audio/wav', pauseBeforeMs: 0 }])).toThrow();
  });

  it('MP3 는 ID3 태그를 떼고 이어 붙인다', () => {
    const id3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 0, 0, 0, 2]), Buffer.from([9, 9]), Buffer.from([0xff, 0xfb, 1])]);
    const j = joinAudio([{ audio: id3, mime: 'audio/mpeg', pauseBeforeMs: 0 }, { audio: Buffer.from([0xff, 0xfb, 2]), mime: 'audio/mpeg', pauseBeforeMs: 300 }]);
    expect([...j.audio]).toEqual([0xff, 0xfb, 1, 0xff, 0xfb, 2]);
  });

  it('무음 WAV 길이', () => {
    expect(parseWav(silentWav(10000))!.data.length).toBe(24000 * 2 * 10);
  });
});

describe('motion mapping', () => {
  const plan = (emotion: ChunkPlan['emotion'], gestures: ChunkPlan['gestures']): ChunkPlan => ({ text: 'x', emotion, gestures, emphasis: [], pauseBeforeMs: 0, pauseAfterMs: 0 });

  it('제스처/감정 태그를 HeyGen motion_prompt 로 변환 (Avatar 6/V)', () => {
    const spec = motionFromPlans([plan('bright', [{ gesture: 'welcome', charIndex: 0 }]), plan('neutral', [{ gesture: 'introduce', charIndex: 3 }])]);
    expect(dominantEmotion(spec.emotions)).toBe('bright');
    const p = heygenMotionPrompt(spec, 'avatar_6', 'cue')!;
    expect(p).toMatch(/cheerful/);
    expect(p).toMatch(/welcoming/);
    expect(p).toMatch(/introducing/);
  });

  it('Avatar IV 는 motion_prompt 미지원 → 무시', () => {
    expect(heygenMotionPrompt({ emotions: ['bright'], gestures: ['welcome'] }, 'avatar_iv', 'cue')).toBeNull();
  });
});

describe('settings merge', () => {
  it('중첩 설정(크로마키)을 부분 갱신해도 나머지 값이 유지된다', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { video: { chroma: { similarity: 0.3 } } } as never);
    expect(s.video.chroma.similarity).toBe(0.3);
    expect(s.video.chroma.color).toBe('#00b140');
    expect(s.video.provider).toBe('mock');
    expect(s.avatarBackend).toBe('video');
  });
});
