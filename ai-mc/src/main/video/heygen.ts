// HeyGen 공급자
//  - 실시간 입력: LiveAvatar LITE 모드 (api.liveavatar.com). 우리 TTS 음성(PCM16 24kHz)을 보내 입 모양만 맞추므로
//    LLM 이 끼어들지 않고 입력한 문장을 그대로 읽는다. 영상은 LiveKit(WebRTC) 방으로 받는다.
//  - 큐시트 사전 렌더링: HeyGen 영상 API v3 (api.heygen.com) 에 음성 파일을 올려 립싱크 영상을 만든다.
// 참고 문서(2026-12 확인): docs.liveavatar.com (LITE mode, sessions/token, sessions/start, sessions/stop),
//   developers.heygen.com (POST /v3/videos, GET /v3/videos/{id}, POST /v3/assets, transparent background videos)

import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ClipSource, StreamSessionInfo, VideoAvatarSettings, VideoProviderInfo } from '@shared/types';
import { videoCacheUrl } from './cache';
import { heygenMotionPrompt } from './motion';
import { httpJson, VideoConfigError, VideoNetworkError, type RenderJob, type SecretGetter, type VideoProvider } from './types';

const LIVE_API = 'https://api.liveavatar.com';
const HEYGEN_API = 'https://api.heygen.com';
const POLL_MS = 5000;
const RENDER_TIMEOUT_MS = 30 * 60 * 1000;

type Json = Record<string, unknown>;
const dataOf = (j: unknown): Json => ((j as Json)?.['data'] as Json) ?? (j as Json) ?? {};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export class HeyGenProvider implements VideoProvider {
  readonly id = 'heygen' as const;
  constructor(private secrets: SecretGetter) {}

  info(s: VideoAvatarSettings): VideoProviderInfo {
    const live = !!this.secrets.get('liveAvatarKey') && !!s.liveAvatarId;
    const render = !!this.secrets.get('heygenKey') && !!s.renderAvatarId;
    const missing: string[] = [];
    if (!this.secrets.get('liveAvatarKey')) missing.push('LiveAvatar API 키');
    if (!s.liveAvatarId) missing.push('LiveAvatar 아바타 ID');
    if (!this.secrets.get('heygenKey')) missing.push('HeyGen API 키');
    if (!s.renderAvatarId) missing.push('HeyGen 아바타 ID');
    return {
      id: 'heygen',
      label: 'HeyGen',
      configured: live || render,
      reason: missing.length ? `미설정: ${missing.join(', ')}` : undefined,
      streaming: live,
      render,
      gestures: s.renderEngine !== 'avatar_iv',
      emotions: s.renderEngine !== 'avatar_iv',
      transparentWebm: true,
      notes: [
        '실시간: LiveAvatar LITE 모드 — 1분당 1크레딧, 연결해 둔 동안 계속 차감됩니다(샌드박스는 무료·짧은 시간 제한).',
        '사전 렌더링: 투명 WebM 은 매팅(matting) 학습된 아바타만 가능합니다. 아니면 MP4 + 그린 배경을 고르세요.',
        '실시간 세션과 영상 API 는 아바타 목록·ID 가 서로 다릅니다. 같은 사람으로 두 곳에 각각 아바타를 만들어야 합니다.',
      ],
    };
  }

  renderKey(s: VideoAvatarSettings): string {
    return ['heygen', s.renderAvatarId, s.renderEngine, s.renderFormat, s.renderFormat === 'mp4' ? s.renderBackground : '', s.aspect].join('|');
  }

  // ------------------------------------------------------------ 실시간 (LiveAvatar LITE)

  async startSession(s: VideoAvatarSettings): Promise<StreamSessionInfo> {
    const key = this.secrets.get('liveAvatarKey');
    if (!key) throw new VideoConfigError('LiveAvatar API 키가 설정되지 않았습니다 (설정 > API 키).');
    if (!s.liveAvatarId) throw new VideoConfigError('LiveAvatar 아바타 ID가 설정되지 않았습니다 (설정 > 아바타).');
    const tok = dataOf(
      await httpJson(
        `${LIVE_API}/v1/sessions/token`,
        {
          method: 'POST',
          headers: { 'X-API-KEY': key, 'Content-Type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            mode: 'LITE',
            avatar_id: s.liveAvatarId,
            is_sandbox: s.liveSandbox,
            video_settings: { quality: s.liveQuality, encoding: 'H264' },
          }),
        },
        'LiveAvatar 세션 토큰',
      ),
    );
    const sessionToken = str(tok['session_token']);
    if (!sessionToken) throw new Error('LiveAvatar: session_token 이 응답에 없습니다.');
    const st = dataOf(
      await httpJson(
        `${LIVE_API}/v1/sessions/start`,
        { method: 'POST', headers: { Authorization: `Bearer ${sessionToken}`, accept: 'application/json' } },
        'LiveAvatar 세션 시작',
      ),
    );
    const info: StreamSessionInfo = {
      kind: 'liveavatar',
      sessionId: str(st['session_id']) || str(tok['session_id']),
      livekitUrl: str(st['livekit_url']),
      livekitToken: str(st['livekit_client_token']),
      wsUrl: str(st['ws_url']),
      maxDurationSec: typeof st['max_session_duration'] === 'number' ? (st['max_session_duration'] as number) : null,
    };
    if (!info.livekitUrl || !info.livekitToken || !info.wsUrl) throw new Error('LiveAvatar: 접속 정보(livekit_url / ws_url)가 응답에 없습니다.');
    return info;
  }

  async stopSession(sessionId: string): Promise<void> {
    const key = this.secrets.get('liveAvatarKey');
    if (!key || !sessionId) return;
    await httpJson(
      `${LIVE_API}/v1/sessions/stop`,
      {
        method: 'POST',
        headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, reason: 'USER_CLOSED' }),
        timeoutMs: 8000,
      },
      'LiveAvatar 세션 종료',
    ).catch((err) => console.warn('[liveavatar] stop failed', (err as Error).message));
  }

  // ------------------------------------------------------------ 사전 렌더링 (HeyGen v3)

  async render(job: RenderJob, signal?: AbortSignal): Promise<ClipSource> {
    const s = job.settings;
    const key = this.secrets.get('heygenKey');
    if (!key) throw new VideoConfigError('HeyGen API 키가 설정되지 않았습니다 (설정 > API 키).');
    if (!s.renderAvatarId) throw new VideoConfigError('HeyGen 아바타 ID가 설정되지 않았습니다 (설정 > 아바타).');
    const headers = { 'X-Api-Key': key, accept: 'application/json' };

    // 1) 음성 업로드 (MP3/WAV, 32MB 이하)
    job.onProgress?.('음성 업로드 중');
    const form = new FormData();
    const ext = job.audioMime === 'audio/mpeg' ? 'mp3' : 'wav';
    form.append('file', new Blob([new Uint8Array(job.audio)], { type: job.audioMime }), `${job.key}.${ext}`);
    const asset = dataOf(await httpJson(`${HEYGEN_API}/v3/assets`, { method: 'POST', headers, body: form, signal, timeoutMs: 120000 }, 'HeyGen 음성 업로드'));
    const assetId = str(asset['asset_id']) || str(asset['id']);
    if (!assetId) throw new Error('HeyGen: asset_id 가 응답에 없습니다.');

    // 2) 영상 생성 요청
    const body: Json = {
      type: 'avatar',
      avatar_id: s.renderAvatarId,
      audio_asset_id: assetId,
      title: `AI MC - ${job.kind === 'idle' ? 'idle loop' : job.text.slice(0, 40)}`,
      resolution: '1080p',
      aspect_ratio: s.aspect,
      output_format: s.renderFormat,
    };
    if (s.renderEngine === 'avatar_6') body['engine'] = { type: 'heygen-avatar-6' };
    if (s.renderEngine === 'avatar_v') body['engine'] = { type: 'avatar_v' };
    // 투명 WebM 은 배경 지정과 함께 쓸 수 없다
    if (s.renderFormat === 'mp4') body['background'] = { type: 'color', value: s.renderBackground };
    const motion = heygenMotionPrompt(job.motion, s.renderEngine, job.kind);
    if (motion) body['motion_prompt'] = motion;
    job.onProgress?.('렌더링 요청 중');
    const created = dataOf(
      await httpJson(
        `${HEYGEN_API}/v3/videos`,
        { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal },
        'HeyGen 영상 생성',
      ),
    );
    const videoId = str(created['video_id']) || str(created['id']);
    if (!videoId) throw new Error('HeyGen: video_id 가 응답에 없습니다.');

    // 3) 완료까지 폴링
    const t0 = Date.now();
    let url = '';
    for (;;) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      if (Date.now() - t0 > RENDER_TIMEOUT_MS) throw new Error('HeyGen: 렌더링이 30분 안에 끝나지 않았습니다.');
      await new Promise((r) => setTimeout(r, POLL_MS));
      let v: Json;
      try {
        v = dataOf(await httpJson(`${HEYGEN_API}/v3/videos/${encodeURIComponent(videoId)}`, { headers, signal }, 'HeyGen 상태 확인'));
      } catch (err) {
        if (err instanceof VideoNetworkError) continue; // 일시적 끊김은 다시 시도
        throw err;
      }
      const status = str(v['status']);
      const sec = Math.round((Date.now() - t0) / 1000);
      job.onProgress?.(`HeyGen 렌더링 중 (${status || '대기'}, ${Math.floor(sec / 60)}분 ${sec % 60}초)`);
      if (status === 'completed') {
        url = str(v['video_url']);
        break;
      }
      if (status === 'failed') throw new Error(`HeyGen 렌더링 실패: ${str(v['failure_message']) || str(v['error']) || JSON.stringify(v['error'] ?? '')}`);
    }
    if (!url) throw new Error('HeyGen: video_url 이 없습니다.');

    // 4) 다운로드 → 로컬 캐시 (이후 네트워크 없이 재생)
    job.onProgress?.('영상 내려받는 중');
    let res: Response;
    try {
      res = await fetch(url, { signal });
    } catch (err) {
      throw new VideoNetworkError(`영상 다운로드 실패: ${(err as Error).message}`);
    }
    if (!res.ok) throw new Error(`영상 다운로드 실패: HTTP ${res.status}`);
    const file = path.join(job.dir, `${job.key}.${s.renderFormat}`);
    await fs.mkdir(job.dir, { recursive: true });
    await fs.writeFile(file + '.part', Buffer.from(await res.arrayBuffer()));
    await fs.rename(file + '.part', file);
    return { video: videoCacheUrl(file), loop: job.kind === 'idle', alpha: s.renderFormat === 'webm', durationMs: job.durationMs };
  }
}
