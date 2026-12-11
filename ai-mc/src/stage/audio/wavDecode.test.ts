import { describe, expect, it } from 'vitest';
import { encodeWavPcm16, wavDurationMs } from '@tts/wav';
import { decodePcmWav } from './player';

// AudioContext 없이 확인하기 위한 최소 가짜 컨텍스트
const fakeCtx = {
  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => data[c] };
  },
} as unknown as BaseAudioContext;

describe('decodePcmWav', () => {
  it('16bit PCM WAV 를 그대로 복원한다', () => {
    const src = new Float32Array(2400).map((_, i) => Math.sin(i / 10) * 0.5);
    const wav = encodeWavPcm16(src, 24000);
    const ab = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer;
    const buf = decodePcmWav(fakeCtx, ab)!;
    expect(buf.sampleRate).toBe(24000);
    expect(buf.length).toBe(2400);
    expect(buf.duration * 1000).toBeCloseTo(wavDurationMs(wav), 3);
    const out = buf.getChannelData(0);
    expect(Math.max(...src.map((x, i) => Math.abs(x - out[i])))).toBeLessThan(1e-4);
  });

  it('WAV 가 아니면 null', () => {
    expect(decodePcmWav(fakeCtx, new TextEncoder().encode('ID3 not a wav file at all, mp3 data here....').buffer as ArrayBuffer)).toBeNull();
  });
});
