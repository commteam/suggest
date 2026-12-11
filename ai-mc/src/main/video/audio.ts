// 영상 렌더/스트리밍용 음성 가공: 문장별 WAV 를 쉼과 함께 하나로 잇기, 무음 WAV 만들기.

export interface PcmFormat {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}

export interface ParsedWav extends PcmFormat {
  data: Buffer;
}

export function parseWav(buf: Buffer): ParsedWav | null {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let fmt: PcmFormat | null = null;
  let audioFormat = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    let size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      audioFormat = buf.readUInt16LE(offset + 8);
      fmt = { channels: buf.readUInt16LE(offset + 10), sampleRate: buf.readUInt32LE(offset + 12), bitsPerSample: buf.readUInt16LE(offset + 22) };
    }
    if (id === 'data') {
      if (size === 0 || size > buf.length - offset - 8) size = buf.length - offset - 8;
      // PCM(1) 또는 WAVE_FORMAT_EXTENSIBLE(0xFFFE)만 지원
      if (!fmt || (audioFormat !== 1 && audioFormat !== 0xfffe)) return null;
      return { ...fmt, data: buf.subarray(offset + 8, offset + 8 + size) };
    }
    offset += 8 + size + (size % 2);
  }
  return null;
}

export function buildWav(fmt: PcmFormat, data: Buffer): Buffer {
  const header = Buffer.alloc(44);
  const blockAlign = (fmt.channels * fmt.bitsPerSample) / 8;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(fmt.channels, 22);
  header.writeUInt32LE(fmt.sampleRate, 24);
  header.writeUInt32LE(fmt.sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(fmt.bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function silence(fmt: PcmFormat, ms: number): Buffer {
  const blockAlign = (fmt.channels * fmt.bitsPerSample) / 8;
  const frames = Math.max(0, Math.round((fmt.sampleRate * ms) / 1000));
  // 8비트 PCM 의 무음은 128
  return Buffer.alloc(frames * blockAlign, fmt.bitsPerSample === 8 ? 128 : 0);
}

export function silentWav(ms: number, sampleRate = 24000): Buffer {
  const fmt = { sampleRate, channels: 1, bitsPerSample: 16 };
  return buildWav(fmt, silence(fmt, ms));
}

export interface AudioPiece {
  audio: Buffer;
  mime: string;
  /** 이 조각 앞에 넣을 쉼 (ms) */
  pauseBeforeMs: number;
}

export interface JoinedAudio {
  audio: Buffer;
  mime: string;
  durationMs: number;
}

/**
 * 문장별 음성을 하나로 잇는다. 모두 같은 형식의 WAV 면 쉼(무음)을 넣어 정확히 잇고,
 * MP3 등은 바이트 단위로 이어 붙인다(프레임 단위라 재생은 되지만 쉼은 들어가지 않음).
 */
export function joinAudio(pieces: AudioPiece[], tailMs = 300): JoinedAudio {
  if (!pieces.length) throw new Error('합칠 음성이 없습니다.');
  const wavs = pieces.map((p) => parseWav(p.audio));
  const first = wavs[0];
  const sameFormat =
    first && wavs.every((w) => w && w.sampleRate === first.sampleRate && w.channels === first.channels && w.bitsPerSample === first.bitsPerSample);
  if (sameFormat && first) {
    const parts: Buffer[] = [];
    wavs.forEach((w, i) => {
      if (i > 0) parts.push(silence(first, pieces[i].pauseBeforeMs));
      parts.push(w!.data);
    });
    parts.push(silence(first, tailMs));
    const data = Buffer.concat(parts);
    const bytesPerSec = (first.sampleRate * first.channels * first.bitsPerSample) / 8;
    return { audio: buildWav(first, data), mime: 'audio/wav', durationMs: (data.length / bytesPerSec) * 1000 };
  }
  if (pieces.every((p) => p.mime === 'audio/mpeg')) {
    return { audio: Buffer.concat(pieces.map((p) => stripId3(p.audio))), mime: 'audio/mpeg', durationMs: 0 };
  }
  throw new Error('문장별 음성 형식이 서로 달라 합칠 수 없습니다.');
}

function stripId3(b: Buffer): Buffer {
  if (b.length > 10 && b.toString('ascii', 0, 3) === 'ID3') {
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    return b.subarray(10 + size);
  }
  return b;
}
