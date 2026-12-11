// 큐시트 영상 캐시 (%APPDATA%/AI MC/video-cache). 네트워크가 끊겨도 여기 있는 영상은 계속 재생된다.

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ClipSource } from '@shared/types';

const VERSION = 1;
export const VIDEO_CACHE_HOST = 'videocache';

export function videoCacheUrl(file: string): string {
  return `mcasset://${VIDEO_CACHE_HOST}/${encodeURIComponent(path.basename(file))}`;
}

export class VideoCache {
  constructor(readonly dir: string) {}

  key(parts: (string | number | null | undefined)[]): string {
    return createHash('sha1').update(JSON.stringify([VERSION, ...parts])).digest('hex');
  }

  private meta(key: string): string {
    return path.join(this.dir, `${key}.json`);
  }

  async get(key: string): Promise<ClipSource | null> {
    try {
      const clip = JSON.parse(await fs.readFile(this.meta(key), 'utf8')) as ClipSource;
      // 실제 파일이 남아 있는지 확인 (사용자가 폴더를 지웠을 수 있음)
      for (const u of [clip.video, clip.audio]) {
        if (u?.startsWith(`mcasset://${VIDEO_CACHE_HOST}/`)) await fs.access(this.file(decodeURIComponent(u.split('/').pop()!)));
      }
      return clip;
    } catch {
      return null;
    }
  }

  async put(key: string, clip: ClipSource): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.meta(key), JSON.stringify(clip, null, 2), 'utf8');
  }

  file(name: string): string {
    const p = path.join(this.dir, path.basename(name));
    return p;
  }

  async clear(): Promise<number> {
    let n = 0;
    try {
      for (const f of await fs.readdir(this.dir)) {
        await fs.rm(path.join(this.dir, f), { force: true });
        if (f.endsWith('.json')) n++;
      }
    } catch {
      /* 없음 */
    }
    return n;
  }
}
