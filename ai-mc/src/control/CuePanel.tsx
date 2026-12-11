import { useEffect, useState } from 'react';
import { EMOTIONS, EMOTION_LABELS, GESTURES, GESTURE_LABELS, type CueItem, type SpeechState } from '@shared/types';
import type { CueController } from './useCues';

const CACHE_BADGE: Record<string, { label: string; cls: string; title: string }> = {
  ready: { label: '준비됨', cls: 'ok', title: '음성이 미리 합성되어 있어 즉시 재생됩니다.' },
  pending: { label: '합성 중', cls: 'busy', title: '음성을 미리 합성하는 중입니다.' },
  error: { label: '오류', cls: 'err', title: '' },
  none: { label: '미합성', cls: 'muted', title: '아직 미리 합성되지 않았습니다. 재생은 되지만 시작이 조금 늦을 수 있습니다.' },
};

const VIDEO_BADGE: Record<string, { label: string; cls: string; title: string }> = {
  ready: { label: '영상 준비됨', cls: 'ok', title: 'AI 휴먼 영상이 미리 렌더링되어 로컬에 저장돼 있습니다. 네트워크 없이 즉시 재생됩니다.' },
  pending: { label: '영상 렌더링 중', cls: 'busy', title: 'AI 휴먼 영상을 만드는 중입니다 (서비스에 따라 수 분 걸릴 수 있음).' },
  error: { label: '영상 오류', cls: 'err', title: '' },
  none: { label: '영상 없음', cls: 'muted', title: '영상이 아직 없습니다. 재생하면 실시간 세션으로 읽습니다(연결돼 있을 때).' },
};

export function CuePanel({ cues, speech }: { cues: CueController; speech: SpeechState }) {
  const { sheet } = cues;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const editing = sheet?.items.find((it) => it.id === editingId) ?? null;
  const playingId = speech.status !== 'idle' ? speech.cueId : null;

  const onNewSheet = async () => {
    // Electron 은 window.prompt 를 지원하지 않으므로 기본 이름으로 만들고 이름 변경 칸을 연다
    await cues.createSheet('새 큐시트');
    setNameDraft('새 큐시트');
    setRenaming(true);
  };
  const onDeleteSheet = async () => {
    if (sheet && window.confirm(`"${sheet.name}" 큐시트를 삭제할까요? 되돌릴 수 없습니다.`)) await cues.deleteSheet();
  };

  return (
    <section className="panel cue-panel">
      <div className="panel-head">
        <h2>큐시트</h2>
        <div className="row gap">
          <select value={sheet?.id ?? ''} onChange={(e) => void cues.selectSheet(e.target.value)} title="큐시트 선택">
            {cues.sheets.length === 0 && <option value="">(큐시트 없음)</option>}
            {cues.sheets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.count})
              </option>
            ))}
          </select>
          <button onClick={onNewSheet}>새 시트</button>
          <button onClick={() => { setNameDraft(sheet?.name ?? ''); setRenaming(true); }} disabled={!sheet}>이름 변경</button>
          <button onClick={() => void cues.importSheet()}>가져오기</button>
          <button onClick={() => void cues.exportSheet()} disabled={!sheet}>내보내기</button>
          <button onClick={onDeleteSheet} disabled={!sheet} className="danger-text">삭제</button>
        </div>
      </div>
      {renaming && sheet && (
        <form
          className="row gap rename"
          onSubmit={(e) => {
            e.preventDefault();
            void cues.renameSheet(nameDraft);
            setRenaming(false);
          }}
        >
          <input autoFocus value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)} />
          <button type="submit" className="primary">확인</button>
          <button type="button" onClick={() => setRenaming(false)}>취소</button>
        </form>
      )}

      {sheet && (
        <>
          <div className="row gap cue-tools">
            <button
              className="primary"
              onClick={() => {
                const it = cues.addItem(editing ? sheet.items.findIndex((x) => x.id === editing.id) : undefined);
                if (it) setEditingId(it.id);
              }}
            >
              + 대사 추가
            </button>
            <button onClick={() => void cues.precacheAll()} title={cues.videoMode ? '모든 항목의 음성 합성과 AI 휴먼 영상 렌더링을 미리 합니다' : '모든 항목의 음성을 미리 합성합니다'}>
              {cues.videoMode ? '전체 미리 준비' : '전체 미리 합성'}
            </button>
            <span className="hint">클릭: 즉시 재생 · Space/PageDown: 다음 큐 · 끌어서 순서 변경</span>
          </div>
          <ol className="cue-list" onDragLeave={() => setDropAt(null)}>
            {sheet.items.map((it, i) => {
              const badge = CACHE_BADGE[it.cacheStatus ?? 'none'];
              const cls = [
                'cue',
                it.id === playingId ? 'playing' : '',
                i === cues.nextIndex ? 'next' : '',
                it.id === editingId ? 'editing' : '',
                dropAt === i && dragFrom !== null ? 'drop-before' : '',
              ].join(' ');
              return (
                <li
                  key={it.id}
                  className={cls}
                  draggable
                  onDragStart={(e) => {
                    setDragFrom(i);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (dragFrom === null) return;
                    e.preventDefault();
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setDropAt(e.clientY > r.top + r.height / 2 ? i + 1 : i);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFrom !== null && dropAt !== null) void cues.moveItem(dragFrom, dropAt);
                    setDragFrom(null);
                    setDropAt(null);
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDropAt(null);
                  }}
                >
                  <button className="cue-main" onClick={() => void cues.playItem(i)} title="클릭하면 바로 읽습니다">
                    <span className="cue-no">{i + 1}</span>
                    <span className="cue-body">
                      <span className="cue-title">
                        {it.id === playingId && <span className="live-dot" />}
                        {it.title || '제목 없음'}
                        {i === cues.nextIndex && <span className="tag next-tag">다음</span>}
                      </span>
                      <span className="cue-text">{it.text}</span>
                      <span className="cue-meta">
                        {it.emotion && <span className="tag">{EMOTION_LABELS[it.emotion]}</span>}
                        {it.gesture && <span className="tag">{GESTURE_LABELS[it.gesture]}</span>}
                        {it.rate !== null && <span className="tag">속도 {it.rate > 0 ? '+' : ''}{it.rate}%</span>}
                        <span className={`tag cache ${badge.cls}`} title={it.cacheStatus === 'error' ? it.cacheError : badge.title}>
                          {cues.videoMode ? '음성 ' : ''}
                          {badge.label}
                        </span>
                        {cues.videoMode && (() => {
                          const vb = VIDEO_BADGE[it.videoStatus ?? 'none'];
                          const detail = cues.videoDetail[it.id];
                          return (
                            <span className={`tag cache video ${vb.cls}`} title={it.videoStatus === 'error' ? it.videoError : detail || vb.title}>
                              {vb.label}
                              {it.videoStatus === 'pending' && detail ? ` · ${detail}` : ''}
                            </span>
                          );
                        })()}
                      </span>
                    </span>
                  </button>
                  <span className="cue-actions">
                    <button onClick={() => setEditingId(it.id === editingId ? null : it.id)} title="편집">편집</button>
                    <button onClick={() => void cues.duplicateItem(it.id)} title="복제">복제</button>
                    <button onClick={() => cues.setNextIndex(i)} title="다음 큐를 이 항목으로">▶다음</button>
                    <button
                      className="danger-text"
                      onClick={() => {
                        if (window.confirm(`"${it.title}" 항목을 삭제할까요?`)) {
                          if (editingId === it.id) setEditingId(null);
                          void cues.deleteItem(it.id);
                        }
                      }}
                      title="삭제"
                    >
                      삭제
                    </button>
                  </span>
                </li>
              );
            })}
            {dragFrom !== null && <li className={`cue-drop-end ${dropAt === sheet.items.length ? 'drop-before' : ''}`} onDragOver={(e) => { e.preventDefault(); setDropAt(sheet.items.length); }} onDrop={(e) => { e.preventDefault(); void cues.moveItem(dragFrom, sheet.items.length); setDragFrom(null); setDropAt(null); }} />}
            {sheet.items.length === 0 && <li className="empty">대사가 없습니다. "+ 대사 추가"를 눌러 시작하세요.</li>}
          </ol>
          {editing && <CueEditor key={editing.id} item={editing} videoMode={cues.videoMode} onSave={(it) => void cues.updateItem(it)} onClose={() => setEditingId(null)} onPreview={(it) => void cues.playItem(sheet.items.findIndex((x) => x.id === it.id))} />}
        </>
      )}
      {!sheet && <p className="empty">큐시트를 만들거나 가져오세요.</p>}
    </section>
  );
}

function CueEditor({ item, videoMode, onSave, onClose, onPreview }: { item: CueItem; videoMode: boolean; onSave: (it: CueItem) => void; onClose: () => void; onPreview: (it: CueItem) => void }) {
  const cuesVideoHint = videoMode ? '하고 AI 휴먼 영상을 미리 렌더링' : '';
  const [draft, setDraft] = useState<CueItem>(item);
  const dirty = JSON.stringify(draft) !== JSON.stringify(item);
  useEffect(
    () => setDraft((d) => ({ ...d, cacheStatus: item.cacheStatus, cacheError: item.cacheError, videoStatus: item.videoStatus, videoError: item.videoError })),
    [item.cacheStatus, item.cacheError, item.videoStatus, item.videoError],
  );
  const save = () => onSave(draft);

  return (
    <div
      className="cue-editor"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
          e.preventDefault();
          save();
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="row gap">
        <label className="grow">
          제목
          <input value={draft.title} placeholder="(비우면 대사 앞부분)" onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </label>
        <label>
          감정
          <select value={draft.emotion} onChange={(e) => setDraft({ ...draft, emotion: e.target.value as CueItem['emotion'] })}>
            <option value="">자동</option>
            {EMOTIONS.map((x) => (
              <option key={x} value={x}>{EMOTION_LABELS[x]}</option>
            ))}
          </select>
        </label>
        <label>
          첫 제스처
          <select value={draft.gesture} onChange={(e) => setDraft({ ...draft, gesture: e.target.value as CueItem['gesture'] })}>
            <option value="">자동</option>
            {GESTURES.map((x) => (
              <option key={x} value={x}>{GESTURE_LABELS[x]}</option>
            ))}
          </select>
        </label>
        <label>
          속도
          <span className="row gap-s">
            <input type="checkbox" checked={draft.rate !== null} onChange={(e) => setDraft({ ...draft, rate: e.target.checked ? 0 : null })} title="이 항목만 속도 지정" />
            <input type="number" min={-50} max={100} step={5} disabled={draft.rate === null} value={draft.rate ?? ''} onChange={(e) => setDraft({ ...draft, rate: Number(e.target.value) })} style={{ width: 64 }} />%
          </span>
        </label>
      </div>
      <label>
        대사
        <textarea
          autoFocus
          rows={4}
          value={draft.text}
          placeholder="읽을 내용. 태그 예: [gesture:소개] [emotion:밝음] [pause:500]"
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        />
      </label>
      {item.cacheStatus === 'error' && <p className="error-text">합성 오류: {item.cacheError}</p>}
      {item.videoStatus === 'error' && <p className="error-text">영상 렌더링 오류: {item.videoError}</p>}
      <div className="row gap">
        <button className="primary" onClick={save} disabled={!dirty}>저장 (Ctrl+S)</button>
        <button onClick={() => onPreview(item)} disabled={dirty || !item.text.trim()}>들어보기</button>
        <button onClick={onClose}>닫기</button>
        {dirty && <span className="hint">저장하면 음성을 미리 합성합니다{cuesVideoHint}.</span>}
      </div>
    </div>
  );
}
