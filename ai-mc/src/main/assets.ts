// 자산(모델·CI·HDRI·애니메이션) 경로 해석과 mcasset:// 프로토콜.
// 사용자 폴더(%APPDATA%/AI MC/assets)에 있는 파일이 설치 폴더의 기본 자산보다 우선한다.

import { app, protocol, shell } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export const ASSET_SCHEME = 'mcasset';

export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  ]);
}

export function bundledAssetsDir(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'assets') : path.join(app.getAppPath(), 'assets');
}

export function userAssetsDir(): string {
  return path.join(app.getPath('userData'), 'assets');
}

export async function ensureUserAssetsDir(): Promise<string> {
  const dir = userAssetsDir();
  for (const sub of ['character', 'animations', 'ci', 'hdri']) await fs.mkdir(path.join(dir, sub), { recursive: true });
  const readme = path.join(dir, '여기에_자산을_넣으세요.txt');
  await fs
    .writeFile(
      readme,
      [
        'AI MC 사용자 자산 폴더',
        '',
        'character/  캐릭터 GLB 모델 + character.config.json (설치 폴더의 기본 설정을 덮어씀)',
        'ci/         ajou_ci.png (투명 PNG, 공식 CI 파일)',
        'hdri/       환경맵 .hdr 파일 (첫 번째 파일 사용)',
        'animations/ 제스처/대기 애니메이션 GLB/FBX (character.config.json 의 clips 에서 지정)',
        '',
        '파일을 넣은 뒤 컨트롤 패널 > 캐릭터 > [캐릭터 다시 불러오기] 를 누르세요.',
      ].join('\r\n'),
      { flag: 'wx' },
    )
    .catch(() => undefined);
  return dir;
}

export async function openAssetsFolder(): Promise<void> {
  const dir = await ensureUserAssetsDir();
  await shell.openPath(dir);
}

/** 상대 경로를 실제 파일로 (사용자 폴더 → 기본 폴더 순) */
export async function resolveAsset(rel: string): Promise<string | null> {
  const clean = path.normalize(rel).replace(/^([/\\])+/, '');
  if (clean.startsWith('..')) return null;
  for (const base of [userAssetsDir(), bundledAssetsDir()]) {
    const p = path.join(base, clean);
    if (!p.startsWith(base)) continue;
    try {
      const st = await fs.stat(p);
      if (st.isFile()) return p;
    } catch {
      /* 다음 */
    }
  }
  return null;
}

/** 폴더 목록 병합 (사용자 폴더 우선) */
export async function listAssets(sub: string): Promise<string[]> {
  const names = new Set<string>();
  for (const base of [userAssetsDir(), bundledAssetsDir()]) {
    try {
      for (const f of await fs.readdir(path.join(base, sub))) names.add(f);
    } catch {
      /* 없음 */
    }
  }
  return [...names].sort();
}

let videoCacheDir: string | null = null;
/** mcasset://videocache/<파일> 로 제공할 영상 캐시 폴더 */
export function setVideoCacheDir(dir: string): void {
  videoCacheDir = dir;
}

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.hdr': 'application/octet-stream',
  '.fbx': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
};

export function handleAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, async (req) => {
    const url = new URL(req.url);
    // mcasset://assets/<path>  또는  mcasset://list/<sub>
    const rel = decodeURIComponent(url.pathname);
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
    if (url.hostname === 'list') {
      const list = await listAssets(rel.replace(/^\/+/, ''));
      return new Response(JSON.stringify(list), { headers: { ...headers, 'Content-Type': 'application/json' } });
    }
    let file: string | null = null;
    if (url.hostname === 'videocache') {
      if (videoCacheDir) {
        const p = path.join(videoCacheDir, path.basename(rel));
        file = await fs.stat(p).then((st) => (st.isFile() ? p : null), () => null);
      }
    } else file = await resolveAsset(rel);
    if (!file) return new Response('not found', { status: 404, headers });
    const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    const data = await fs.readFile(file);
    // 영상 반복 재생·탐색을 위해 Range 요청 지원
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
    if (range && (range[1] || range[2])) {
      const size = data.length;
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(size - 1, end);
      if (start > end) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
      return new Response(data.subarray(start, end + 1), {
        status: 206,
        headers: { ...headers, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
      });
    }
    return new Response(data, { headers: { ...headers, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(data.length) } });
  });
}
