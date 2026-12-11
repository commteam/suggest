import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings, SpeechState, Toast, TTSStatus, VideoStatus } from '@shared/types';
import { api, events, isTyping, latency } from './api';
import { useCues } from './useCues';
import { LivePanel } from './LivePanel';
import { CuePanel } from './CuePanel';
import { StatusPanel } from './StatusPanel';
import { SettingsPanel } from './SettingsPanel';

const IDLE: SpeechState = { status: 'idle', utteranceId: null, text: '', chunkText: '', chunkIndex: 0, chunkTotal: 0, progress: 0, cueId: null, queueLength: 0 };

interface ToastItem extends Toast {
  id: number;
}

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [speech, setSpeech] = useState<SpeechState>(IDLE);
  const [tts, setTts] = useState<TTSStatus | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [view, setView] = useState<'run' | 'settings'>('run');
  const [startMs, setStartMs] = useState<number | null>(null);
  const [video, setVideo] = useState<VideoStatus | null>(null);
  const cues = useCues(settings);

  const pushToast = useCallback((t: Toast) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts.slice(-4), { ...t, id }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), t.level === 'error' ? 9000 : 5000);
  }, []);

  useEffect(() => {
    void api.getSettings().then(setSettings);
    void api.speechState().then((s) => s && setSpeech(s));
    void api.ttsStatus().then((s) => s && setTts(s));
    void api.videoStatus().then((v) => v && setVideo(v));
    const offs = [
      events.onSettings(setSettings),
      events.onState((st) => {
        // 읽기 요청 → 실제 소리 시작까지 걸린 시간
        if (st.status === 'speaking' && latency.requestedAt) {
          setStartMs(Math.round(performance.now() - latency.requestedAt));
          latency.requestedAt = 0;
        }
        setSpeech(st);
      }),
      events.onTTSStatus(setTts),
      events.onVideoStatus(setVideo),
      events.onPreview(setPreview),
      events.onToast(pushToast),
    ];
    return () => offs.forEach((off) => off());
  }, [pushToast]);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings((cur) => (cur ? { ...cur, ...patch } : cur));
    setSettings(await api.updateSettings(patch));
  }, []);

  // 전역 단축키
  const speechRef = useRef(speech);
  speechRef.current = speech;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        void api.stop();
        return;
      }
      if (e.code === 'Space' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        const st = speechRef.current.status;
        if (st === 'paused') void api.resume();
        else if (st !== 'idle') void api.pause();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const typing = isTyping(e.target);
      if ((e.code === 'Space' && !typing) || (e.key === 'PageDown' && (e.target as HTMLElement)?.tagName !== 'TEXTAREA')) {
        // 버튼에 포커스가 있을 때 Space 가 버튼을 누르지 않도록
        e.preventDefault();
        if (!e.repeat) void cues.playNext();
        return;
      }
      if (e.key === 'PageUp' && (e.target as HTMLElement)?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        cues.setNextIndex(Math.max(0, cues.nextIndex - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cues]);

  // 다음 큐 항목이 보이도록 스크롤
  useEffect(() => {
    document.querySelector('.cue.next')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [cues.nextIndex]);

  if (!settings) return <div className="loading">불러오는 중…</div>;

  return (
    <div className="app">
      <header className="topbar">
        <h1>AI 사회자</h1>
        <nav className="seg">
          <button className={view === 'run' ? 'on' : ''} onClick={() => setView('run')}>진행</button>
          <button className={view === 'settings' ? 'on' : ''} onClick={() => setView('settings')}>설정</button>
        </nav>
        <div className="top-status">
          <span className={`pill st-${speech.status}`}>{{ idle: '대기', preparing: '준비 중', speaking: '말하는 중', paused: '일시정지' }[speech.status]}</span>
          <span className={`dot conn-${tts?.connection ?? 'unknown'}`} title={tts?.message ?? ''} />
          {settings.singleMonitorTest && <span className="pill muted">1모니터 테스트</span>}
        </div>
      </header>
      {view === 'run' ? (
        <main className="run-layout">
          <div className="col-left">
            <LivePanel settings={settings} speech={speech} onSettings={updateSettings} />
            <StatusPanel speech={speech} tts={tts} preview={preview} startMs={startMs} video={video} />
          </div>
          <div className="col-right">
            <CuePanel cues={cues} speech={speech} />
          </div>
        </main>
      ) : (
        <main className="settings-layout">
          <SettingsPanel settings={settings} onSettings={updateSettings} />
          <aside className="settings-side">
            <StatusPanel speech={speech} tts={tts} preview={preview} startMs={startMs} video={video} />
          </aside>
        </main>
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.level}`} onClick={() => setToasts((ts) => ts.filter((x) => x.id !== t.id))}>
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
