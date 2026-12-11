import { describe, expect, it } from 'vitest';
import { chromaDistance, hexToRgb, keyPixel, type RGB } from './chroma';
import { DEFAULT_SETTINGS } from '../../shared/defaults';
import { splitPcm, floatToPcm16 } from './pcm';

const c = DEFAULT_SETTINGS.video.chroma;
const params = { key: hexToRgb(c.color), similarity: c.similarity, smoothness: c.smoothness, spill: c.spill };
const rgb = (r: number, g: number, b: number): RGB => [r / 255, g / 255, b / 255];
const alphaOf = (col: RGB) => keyPixel(col, chromaDistance(col, params.key), params).alpha;

describe('chroma key (기본값)', () => {
  it('그린스크린 배경과 그림자 진 녹색은 투명', () => {
    expect(alphaOf(rgb(0, 177, 64))).toBe(0);
    expect(alphaOf(rgb(0, 120, 45))).toBe(0);
    expect(alphaOf(rgb(30, 200, 80))).toBe(0);
  });

  it('정장(남색)·흰 셔츠·피부·검은 머리는 불투명', () => {
    for (const col of [rgb(28, 36, 64), rgb(246, 246, 250), rgb(236, 200, 178), rgb(46, 32, 28), rgb(20, 20, 24)]) expect(alphaOf(col)).toBe(1);
  });

  it('despill: 녹색이 번진 가장자리 색은 녹색 성분이 줄어든다', () => {
    const edge = rgb(120, 175, 120);
    const d = chromaDistance(edge, params.key);
    const out = keyPixel(edge, d, params);
    expect(out.alpha).toBeGreaterThan(0);
    expect(out.rgb[1] - out.rgb[0]).toBeLessThan(edge[1] - edge[0]);
  });
});

describe('LiveAvatar PCM', () => {
  it('PCM16 1초 조각 (24kHz → 48000바이트)', () => {
    const pcm = floatToPcm16(new Float32Array(24000 * 2.5).fill(0.5));
    const parts = splitPcm(pcm);
    expect(parts.map((p) => p.length)).toEqual([48000, 48000, 24000]);
    expect(new DataView(pcm.buffer).getInt16(0, true)).toBe(16383);
  });
});
