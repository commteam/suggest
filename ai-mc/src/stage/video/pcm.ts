// LiveAvatar LITE 로 보낼 음성: PCM16 / 24kHz / 모노, 약 1초 단위 base64 조각

export const LIVE_SAMPLE_RATE = 24000;

export async function resampleMono(buf: AudioBuffer, rate = LIVE_SAMPLE_RATE): Promise<Float32Array> {
  if (buf.sampleRate === rate && buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * rate)), rate);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  return out.getChannelData(0);
}

export function floatToPcm16(f: Float32Array): Uint8Array {
  const out = new Uint8Array(f.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < f.length; i++) {
    const v = Math.max(-1, Math.min(1, f[i]));
    dv.setInt16(i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return out;
}

export function bytesToBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** PCM16 바이트를 ms 단위 조각으로 (WebSocket 1MB 제한보다 충분히 작게) */
export function splitPcm(pcm: Uint8Array, ms = 1000, rate = LIVE_SAMPLE_RATE): Uint8Array[] {
  const step = Math.round((rate * ms) / 1000) * 2;
  const out: Uint8Array[] = [];
  for (let i = 0; i < pcm.length; i += step) out.push(pcm.subarray(i, Math.min(pcm.length, i + step)));
  return out;
}
