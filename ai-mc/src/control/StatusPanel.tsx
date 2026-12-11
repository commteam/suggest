import { useEffect, useState } from 'react';
import { TTS_PROVIDER_LABELS, VIDEO_PROVIDER_LABELS, type SpeechState, type StreamConnection, type TTSStatus, type VideoStatus } from '@shared/types';
import { api } from './api';

const STATUS_LABEL: Record<SpeechState['status'], string> = {
  idle: '대기',
  preparing: '준비 중',
  speaking: '말하는 중',
  paused: '일시정지',
};

const CONN_LABEL: Record<TTSStatus['connection'], string> = {
  unknown: '확인 전',
  ok: '연결됨',
  offline: '오프라인',
  'not-configured': '키 미설정',
  error: '오류',
};

const STREAM_LABEL: Record<StreamConnection, string> = {
  off: '연결 안 됨',
  connecting: '연결 중',
  connected: '실시간 연결됨',
  error: '오류',
  offline: '오프라인',
  unsupported: '실시간 미지원',
};
const STREAM_DOT: Record<StreamConnection, string> = {
  off: 'unknown',
  connecting: 'unknown',
  connected: 'ok',
  error: 'error',
  offline: 'offline',
  unsupported: 'not-configured',
};

function VideoLine({ v }: { v: VideoStatus }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!v.sessionStartedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [v.sessionStartedAt]);
  const mins = v.sessionStartedAt ? Math.floor((now - v.sessionStartedAt) / 60000) : 0;
  const busy = v.stream === 'connecting';
  return (
    <>
      <div className="tts-line video-line">
        <span className={`dot conn-${STREAM_DOT[v.stream]}`} />
        <span>
          AI 휴먼 · {VIDEO_PROVIDER_LABELS[v.provider].split(' (')[0]} · {STREAM_LABEL[v.stream]}
          {v.sessionStartedAt ? ` · ${mins}분째` : ''}
          {!v.idleReady && ' · 대기 영상 없음'}
        </span>
        {v.stream === 'connected' ? (
          <button className="small-btn" onClick={() => void api.videoDisconnect()} title="실시간 세션을 끊습니다 (과금 중지)">끊기</button>
        ) : (
          <button className="small-btn" disabled={busy} onClick={() => void api.videoConnect()} title="실시간 입력용 스트리밍 세션을 엽니다">연결</button>
        )}
      </div>
      {v.message && v.stream !== 'connected' && <div className={`hint small ${v.stream === 'error' || v.stream === 'offline' ? 'error-text' : ''}`}>{v.message}</div>}
    </>
  );
}

export function StatusPanel({ speech, tts, preview, startMs, video }: { speech: SpeechState; tts: TTSStatus | null; preview: string | null; startMs: number | null; video: VideoStatus | null }) {
  const total = Math.max(1, speech.chunkTotal);
  const overall = speech.status === 'idle' ? 0 : Math.min(1, (speech.chunkIndex + speech.progress) / total);
  return (
    <section className="panel status-panel">
      <div className="panel-head">
        <h2>상태</h2>
        <span className={`pill st-${speech.status}`}>{STATUS_LABEL[speech.status]}</span>
      </div>
      <div className="status-grid">
        <div className="preview-box" title="사회자 화면 미리보기">
          {preview ? <img src={preview} alt="미리보기" /> : <span className="hint">미리보기 대기 중</span>}
        </div>
        <div className="status-info">
          <div className="now-text">{speech.status === 'idle' ? <span className="hint">현재 읽는 대사가 없습니다.</span> : speech.chunkText || speech.text}</div>
          <div className="progress" aria-label="진행률">
            <div className="bar" style={{ width: `${overall * 100}%` }} />
          </div>
          <div className="row gap small">
            <span>
              문장 {speech.status === 'idle' ? 0 : Math.min(speech.chunkIndex + 1, total)} / {speech.status === 'idle' ? 0 : total}
            </span>
            <span>대기열 {speech.queueLength}</span>
            {startMs !== null && <span title="마지막 읽기 요청부터 소리가 나기 시작할 때까지">시작 지연 {startMs}ms</span>}
          </div>
          <div className="tts-line">
            <span className={`dot conn-${tts?.connection ?? 'unknown'}`} />
            <span>
              {tts ? `${TTS_PROVIDER_LABELS[tts.provider].split(' (')[0]} · ${CONN_LABEL[tts.connection]}` : '음성 상태 확인 중'}
              {tts?.lastLatencyMs != null && ` · ${tts.lastLatencyMs}ms`}
            </span>
            <button className="small-btn" onClick={() => void api.ttsCheck()}>연결 확인</button>
          </div>
          {tts?.message && <div className="hint small">{tts.message}</div>}
          {video?.backend === 'video' && <VideoLine v={video} />}
        </div>
      </div>
    </section>
  );
}
