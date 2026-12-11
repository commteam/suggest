import { useState } from 'react';
import { EMOTIONS, EMOTION_LABELS, GESTURES, GESTURE_LABELS, type Settings, type SpeechState } from '@shared/types';
import { api } from './api';

export function LivePanel({ settings, speech, onSettings }: { settings: Settings; speech: SpeechState; onSettings: (p: Partial<Settings>) => void }) {
  const [text, setText] = useState('');
  const [clearAfter, setClearAfter] = useState(true);
  const mode = settings.playback.whileSpeaking;
  const busy = speech.status !== 'idle';

  const read = async (m?: 'queue' | 'interrupt') => {
    if (!text.trim()) return;
    await api.speak({ text, mode: m ?? mode });
    if (clearAfter) setText('');
  };

  return (
    <section className="panel live-panel">
      <div className="panel-head">
        <h2>실시간 입력</h2>
        <div className="row gap">
          <span className="seg" role="radiogroup" title="말하는 중 새 대사가 들어오면">
            <button className={mode === 'queue' ? 'on' : ''} onClick={() => onSettings({ playback: { whileSpeaking: 'queue' } })}>대기열</button>
            <button className={mode === 'interrupt' ? 'on' : ''} onClick={() => onSettings({ playback: { whileSpeaking: 'interrupt' } })}>즉시 끊고 읽기</button>
          </span>
        </div>
      </div>
      <textarea
        className="live-input"
        rows={4}
        value={text}
        placeholder="읽을 내용을 입력하고 Ctrl+Enter. 태그: [gesture:소개] [emotion:밝음] [pause:500]"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            // Shift 를 함께 누르면 설정과 반대 방식
            void read(e.shiftKey ? (mode === 'queue' ? 'interrupt' : 'queue') : undefined);
          }
        }}
      />
      <div className="row gap wrap">
        <button className="primary big" onClick={() => void read()} disabled={!text.trim()}>
          읽기 <kbd>Ctrl+Enter</kbd>
        </button>
        <button className="big" onClick={() => void (speech.status === 'paused' ? api.resume() : api.pause())} disabled={!busy}>
          {speech.status === 'paused' ? '재개' : '일시정지'} <kbd>Ctrl+Space</kbd>
        </button>
        <button className="danger big" onClick={() => void api.stop()} disabled={!busy}>
          정지 <kbd>Esc</kbd>
        </button>
        <label className="check">
          <input type="checkbox" checked={clearAfter} onChange={(e) => setClearAfter(e.target.checked)} /> 읽은 뒤 입력 지우기
        </label>
      </div>
      <div className="quick">
        <span className="quick-label">표정</span>
        {EMOTIONS.map((e) => (
          <button key={e} className="chip" onClick={() => void api.setEmotion(e)}>{EMOTION_LABELS[e]}</button>
        ))}
      </div>
      <div className="quick">
        <span className="quick-label">동작</span>
        {GESTURES.map((g) => (
          <button key={g} className="chip" onClick={() => void api.playGesture(g)}>{GESTURE_LABELS[g]}</button>
        ))}
      </div>
    </section>
  );
}
