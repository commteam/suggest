// 큐시트(행사별 대사 목록) 저장소: userData/cue-sheets/<id>.json

import { app, dialog, type BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { uid } from '@shared/defaults';
import { EMOTIONS, GESTURES, type CueItem, type CueSheet, type CueSheetSummary } from '@shared/types';

export class CueStore {
  readonly dir = path.join(app.getPath('userData'), 'cue-sheets');

  private file(id: string): string {
    return path.join(this.dir, `${id.replace(/[^a-zA-Z0-9_-]/g, '')}.json`);
  }

  async init(sampleDir: string): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const existing = await fs.readdir(this.dir).catch(() => []);
    if (existing.some((f) => f.endsWith('.json'))) return;
    // 첫 실행: 예제 큐시트 복사
    try {
      for (const f of await fs.readdir(sampleDir)) {
        if (!f.endsWith('.json')) continue;
        const sheet = normalizeSheet(JSON.parse(await fs.readFile(path.join(sampleDir, f), 'utf8')));
        await this.save(sheet);
      }
    } catch (err) {
      console.warn('[cues] sample import failed', err);
    }
  }

  async list(): Promise<CueSheetSummary[]> {
    const out: CueSheetSummary[] = [];
    for (const f of await fs.readdir(this.dir).catch(() => [] as string[])) {
      if (!f.endsWith('.json')) continue;
      try {
        const s = JSON.parse(await fs.readFile(path.join(this.dir, f), 'utf8')) as CueSheet;
        out.push({ id: s.id, name: s.name, count: s.items?.length ?? 0, updatedAt: s.updatedAt ?? 0 });
      } catch {
        /* 손상된 파일 무시 */
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async load(id: string): Promise<CueSheet | null> {
    try {
      return normalizeSheet(JSON.parse(await fs.readFile(this.file(id), 'utf8')));
    } catch {
      return null;
    }
  }

  async save(sheet: CueSheet): Promise<CueSheet> {
    const s = normalizeSheet({ ...sheet, updatedAt: Date.now() });
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = this.file(s.id) + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(s, null, 2), 'utf8');
    await fs.rename(tmp, this.file(s.id));
    return s;
  }

  async remove(id: string): Promise<void> {
    await fs.unlink(this.file(id)).catch(() => undefined);
  }

  async importDialog(win: BrowserWindow): Promise<CueSheet | null> {
    const r = await dialog.showOpenDialog(win, {
      title: '큐시트 가져오기',
      filters: [{ name: '큐시트 JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const raw = JSON.parse(await fs.readFile(r.filePaths[0], 'utf8'));
    const sheet = normalizeSheet(raw);
    // 같은 ID 가 있으면 덮어쓰지 않도록 새 ID
    if (await this.load(sheet.id)) sheet.id = uid('sheet_');
    return this.save(sheet);
  }

  async exportDialog(win: BrowserWindow, id: string): Promise<string | null> {
    const sheet = await this.load(id);
    if (!sheet) return null;
    const r = await dialog.showSaveDialog(win, {
      title: '큐시트 내보내기',
      defaultPath: `${sheet.name.replace(/[\\/:*?"<>|]/g, '_')}.json`,
      filters: [{ name: '큐시트 JSON', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return null;
    // 캐시 상태는 PC마다 다르므로 빼고 내보낸다 (Claude 분석은 유지)
    const clean = { ...sheet, items: sheet.items.map(({ cacheStatus: _c, cacheError: _e, ...rest }) => rest) };
    await fs.writeFile(r.filePath, JSON.stringify(clean, null, 2), 'utf8');
    return r.filePath;
  }
}

/** 외부 JSON 을 안전한 CueSheet 로 정리. 단순 배열/문자열 목록도 받아 준다. */
export function normalizeSheet(raw: unknown): CueSheet {
  const obj = (Array.isArray(raw) ? { items: raw } : raw ?? {}) as Partial<CueSheet> & { items?: unknown[]; title?: string };
  const items: CueItem[] = (obj.items ?? []).map((it, i) => {
    const r = (typeof it === 'string' ? { text: it } : it ?? {}) as Partial<CueItem>;
    const text = String(r.text ?? '');
    return {
      id: typeof r.id === 'string' && r.id ? r.id : uid('cue_'),
      title: String(r.title ?? '').trim() || text.slice(0, 18) || `대사 ${i + 1}`,
      text,
      emotion: (EMOTIONS as readonly string[]).includes(r.emotion as string) ? (r.emotion as CueItem['emotion']) : '',
      gesture: (GESTURES as readonly string[]).includes(r.gesture as string) ? (r.gesture as CueItem['gesture']) : '',
      rate: typeof r.rate === 'number' && isFinite(r.rate) ? Math.max(-50, Math.min(100, r.rate)) : null,
      analysis: r.analysis && Array.isArray(r.analysis.sentences) ? r.analysis : null,
      cacheStatus: r.cacheStatus ?? 'none',
      cacheError: r.cacheError,
    };
  });
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : uid('sheet_'),
    name: String(obj.name ?? obj.title ?? '새 큐시트'),
    items,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}
