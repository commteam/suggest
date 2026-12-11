// 큐시트 상태 관리 훅: 시트 목록, 현재 시트, 편집 저장, 사전 캐싱, 다음 큐 포인터

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CueItem, CueSheet, CueSheetSummary, Settings } from '@shared/types';
import { uid } from '@shared/defaults';
import { api, events } from './api';

export interface CueController {
  sheets: CueSheetSummary[];
  sheet: CueSheet | null;
  /** 다음에 재생할 항목 인덱스 (Space / PageDown) */
  nextIndex: number;
  setNextIndex: (i: number) => void;
  selectSheet: (id: string) => Promise<void>;
  createSheet: (name: string) => Promise<void>;
  renameSheet: (name: string) => Promise<void>;
  deleteSheet: () => Promise<void>;
  importSheet: () => Promise<void>;
  exportSheet: () => Promise<void>;
  addItem: (after?: number) => CueItem | null;
  updateItem: (item: CueItem) => Promise<void>;
  duplicateItem: (id: string) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  moveItem: (from: number, to: number) => Promise<void>;
  playItem: (index: number) => Promise<void>;
  playNext: () => Promise<void>;
  precacheAll: () => Promise<void>;
  reload: () => Promise<void>;
}

const needsAudio = (a: CueItem, b: CueItem) => a.text !== b.text || a.rate !== b.rate;

export function useCues(settings: Settings | null): CueController {
  const [sheets, setSheets] = useState<CueSheetSummary[]>([]);
  const [sheet, setSheet] = useState<CueSheet | null>(null);
  const [nextIndex, setNextIndex] = useState(0);
  const sheetRef = useRef<CueSheet | null>(null);
  sheetRef.current = sheet;

  const refreshList = useCallback(async () => setSheets(await api.listSheets()), []);

  const persist = useCallback(async (next: CueSheet) => {
    setSheet(next);
    const saved = await api.saveSheet(next);
    // 저장하는 동안 들어온 캐시 진행 상태를 덮어쓰지 않도록 현재 상태 기준으로 병합
    setSheet((cur) => (cur && cur.id === saved.id ? { ...saved, items: saved.items.map((it) => ({ ...it, ...pickCache(cur.items.find((c) => c.id === it.id)) })) } : cur));
    void refreshList();
    return saved;
  }, [refreshList]);

  const precacheMissing = useCallback(async (s: CueSheet) => {
    const ids = s.items.filter((it) => it.text.trim() && it.cacheStatus !== 'ready').map((it) => it.id);
    if (ids.length) await api.precache(s.id, ids);
  }, []);

  const selectSheet = useCallback(async (id: string) => {
    const s = await api.loadSheet(id);
    if (!s) return;
    setSheet(s);
    setNextIndex(0);
    void precacheMissing(s);
  }, [precacheMissing]);

  // 초기 로드
  const initialized = useRef(false);
  useEffect(() => {
    if (!settings || initialized.current) return;
    initialized.current = true;
    void (async () => {
      const list = await api.listSheets();
      setSheets(list);
      const id = list.find((x) => x.id === settings.lastCueSheetId)?.id ?? list[0]?.id;
      if (id) await selectSheet(id);
    })();
  }, [settings, selectSheet]);

  // 음성 설정이 바뀌면 캐시가 무효가 되므로 시트를 다시 불러와 상태 확인 + 재합성
  const ttsKey = settings ? JSON.stringify({ ...settings.tts, volume: 0 }) : '';
  const lastTtsKey = useRef(ttsKey);
  useEffect(() => {
    if (!ttsKey || lastTtsKey.current === ttsKey) return;
    lastTtsKey.current = ttsKey;
    const id = sheetRef.current?.id;
    if (!id) return;
    const t = setTimeout(() => void selectSheet(id).then(() => undefined), 1200);
    return () => clearTimeout(t);
  }, [ttsKey, selectSheet]);

  // 사전 캐싱 진행 상황
  useEffect(
    () =>
      events.onCacheProgress((p) => {
        setSheet((cur) =>
          cur && cur.id === p.sheetId
            ? { ...cur, items: cur.items.map((it) => (it.id === p.itemId ? { ...it, cacheStatus: p.status, cacheError: p.error } : it)) }
            : cur,
        );
      }),
    [],
  );

  const createSheet = useCallback(async (name: string) => {
    const s: CueSheet = { id: uid('sheet_'), name: name || '새 큐시트', items: [], updatedAt: Date.now() };
    const saved = await api.saveSheet(s);
    await refreshList();
    setSheet(saved);
    setNextIndex(0);
    await api.updateSettings({ lastCueSheetId: saved.id });
  }, [refreshList]);

  const renameSheet = useCallback(async (name: string) => {
    const s = sheetRef.current;
    if (s && name.trim()) await persist({ ...s, name: name.trim() });
  }, [persist]);

  const deleteSheet = useCallback(async () => {
    const s = sheetRef.current;
    if (!s) return;
    await api.deleteSheet(s.id);
    const list = await api.listSheets();
    setSheets(list);
    setSheet(null);
    if (list[0]) await selectSheet(list[0].id);
  }, [selectSheet]);

  const importSheet = useCallback(async () => {
    const s = await api.importSheet();
    if (!s) return;
    await refreshList();
    await selectSheet(s.id);
  }, [refreshList, selectSheet]);

  const exportSheet = useCallback(async () => {
    const s = sheetRef.current;
    if (s) await api.exportSheet(s.id);
  }, []);

  const addItem = useCallback((after?: number) => {
    const s = sheetRef.current;
    if (!s) return null;
    const item: CueItem = { id: uid('cue_'), title: '', text: '', emotion: '', gesture: '', rate: null, analysis: null, cacheStatus: 'none' };
    const items = [...s.items];
    items.splice(after === undefined ? items.length : after + 1, 0, item);
    setSheet({ ...s, items });
    return item;
  }, []);

  const updateItem = useCallback(async (item: CueItem) => {
    const s = sheetRef.current;
    if (!s) return;
    const prev = s.items.find((it) => it.id === item.id);
    const changedAudio = !prev || needsAudio(prev, item) || prev.cacheStatus === 'error';
    const next: CueItem = changedAudio ? { ...item, analysis: prev && prev.text === item.text ? item.analysis : null, cacheStatus: 'none', cacheError: undefined } : item;
    if (!next.title.trim()) next.title = next.text.replace(/\[[^\]]*\]/g, '').trim().slice(0, 18) || '제목 없음';
    const saved = await persist({ ...s, items: s.items.map((it) => (it.id === item.id ? next : it)) });
    if (changedAudio && next.text.trim()) await api.precache(saved.id, [next.id]);
  }, [persist]);

  const duplicateItem = useCallback(async (id: string) => {
    const s = sheetRef.current;
    if (!s) return;
    const i = s.items.findIndex((it) => it.id === id);
    if (i < 0) return;
    const items = [...s.items];
    // 텍스트가 같으므로 오디오 캐시는 그대로 재사용된다
    items.splice(i + 1, 0, { ...s.items[i], id: uid('cue_'), title: `${s.items[i].title} (복사)` });
    await persist({ ...s, items });
  }, [persist]);

  const deleteItem = useCallback(async (id: string) => {
    const s = sheetRef.current;
    if (!s) return;
    const i = s.items.findIndex((it) => it.id === id);
    await persist({ ...s, items: s.items.filter((it) => it.id !== id) });
    setNextIndex((n) => (i >= 0 && i < n ? n - 1 : n));
  }, [persist]);

  const moveItem = useCallback(async (from: number, to: number) => {
    const s = sheetRef.current;
    if (!s || from === to) return;
    const items = [...s.items];
    const [it] = items.splice(from, 1);
    items.splice(to > from ? to - 1 : to, 0, it);
    await persist({ ...s, items });
  }, [persist]);

  const playItem = useCallback(async (index: number) => {
    const s = sheetRef.current;
    const it = s?.items[index];
    if (!s || !it || !it.text.trim()) return;
    setNextIndex(index + 1);
    // 큐시트 항목은 즉시 재생 (현재 발화를 끊는다)
    await api.speak({ text: it.text, mode: 'interrupt', cueId: it.id, sheetId: s.id });
  }, []);

  const nextRef = useRef(nextIndex);
  nextRef.current = nextIndex;
  const playNext = useCallback(async () => {
    const s = sheetRef.current;
    if (!s) return;
    let i = nextRef.current;
    while (i < s.items.length && !s.items[i].text.trim()) i++;
    if (i >= s.items.length) return;
    await playItem(i);
  }, [playItem]);

  const precacheAll = useCallback(async () => {
    const s = sheetRef.current;
    if (s) await api.precache(s.id, null);
  }, []);

  const reload = useCallback(async () => {
    const id = sheetRef.current?.id;
    if (id) await selectSheet(id);
    await refreshList();
  }, [selectSheet, refreshList]);

  return {
    sheets,
    sheet,
    nextIndex,
    setNextIndex,
    selectSheet,
    createSheet,
    renameSheet,
    deleteSheet,
    importSheet,
    exportSheet,
    addItem,
    updateItem,
    duplicateItem,
    deleteItem,
    moveItem,
    playItem,
    playNext,
    precacheAll,
    reload,
  };
}

function pickCache(it: CueItem | undefined): Partial<CueItem> {
  return it ? { cacheStatus: it.cacheStatus, cacheError: it.cacheError } : {};
}
