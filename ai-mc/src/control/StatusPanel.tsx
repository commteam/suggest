import { TTS_PROVIDER_LABELS, type SpeechState, type TTSStatus } from '@shared/types';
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

export function StatusPanel({ speech, tts, preview, startMs }: { speech: SpeechState; tts: TTSStatus | null; preview: string | null; startMs: number | null }) {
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
        </div>
      </div>
    </section>
  );
}
