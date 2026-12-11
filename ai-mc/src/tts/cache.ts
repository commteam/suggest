// TTS 결과 디스크 캐시 (음성 + viseme/word 타이밍). 큐시트 저장 시 미리 채워 두면
// 클릭 즉시(디스크 읽기 수 ms) 재생되고, 네트워크가 끊겨도 재생할 수 있다.

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { TTSResult } from './types';

const VERSION = 1;

interface Meta {
  mime: string;
  visemes: TTSResult['visemes'];
  words: TTSResult['words'];
  durationMs: number;
  lipsync: TTSResult['lipsync'];
  text: string;
  provider: string;
  createdAt: number;
}

export class TTSCache {
  private mem = new Map<string, TTSResult>();
  private readonly memLimit = 120;

  constructor(private dir: string) {}

  key(provider: string, voiceKey: string, rate: number, text: string): string {
    return createHash('sha1').update(JSON.stringify([VERSION, provider, voiceKey, rate, text])).digest('hex');
  }

  async get(key: string): Promise<TTSResult | null> {
    const hit = this.mem.get(key);
    if (hit) {
      this.mem.delete(key);
      this.mem.set(key, hit);
      return hit;
    }
    try {
      const [metaRaw, audio] = await Promise.all([
        fs.readFile(path.join(this.dir, key + '.json'), 'utf8'),
        fs.readFile(path.join(this.dir, key + '.audio')),
      ]);
      const meta = JSON.parse(metaRaw) as Meta;
      const res: TTSResult = { audio, mime: meta.mime, visemes: meta.visemes, words: meta.words, durationMs: meta.durationMs, lipsync: meta.lipsync };
      this.remember(key, res);
      return res;
    } catch {
      return null;
    }
  }

  async has(key: string): Promise<boolean> {
    if (this.mem.has(key)) return true;
    try {
      await fs.access(path.join(this.dir, key + '.audio'));
      return true;
    } catch {
      return false;
    }
  }

  async put(key: string, res: TTSResult, info: { text: string; provider: string }): Promise<void> {
    this.remember(key, res);
    await fs.mkdir(this.dir, { recursive: true });
    const meta: Meta = {
      mime: res.mime,
      visemes: res.visemes,
      words: res.words,
      durationMs: res.durationMs,
      lipsync: res.lipsync,
      text: info.text,
      provider: info.provider,
      createdAt: Date.now(),
    };
    // 오디오를 먼저 쓰고 메타를 나중에 써서, 메타가 있으면 오디오도 완전하도록 한다
    await fs.writeFile(path.join(this.dir, key + '.audio'), res.audio);
    await fs.writeFile(path.join(this.dir, key + '.json'), JSON.stringify(meta));
  }

  async clear(): Promise<number> {
    this.mem.clear();
    let n = 0;
    try {
      for (const f of await fs.readdir(this.dir)) {
        await fs.unlink(path.join(this.dir, f)).catch(() => undefined);
        n++;
      }
    } catch {
      /* 없음 */
    }
    return Math.floor(n / 2);
  }

  private remember(key: string, res: TTSResult): void {
    this.mem.set(key, res);
    while (this.mem.size > this.memLimit) this.mem.delete(this.mem.keys().next().value!);
  }
}
