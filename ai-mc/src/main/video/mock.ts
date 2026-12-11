// 목업 공급자: API 키 없이 전체 흐름(사전 렌더 → 캐시 → 재생, 스트리밍, 크로스페이드, 크로마키)을 검증한다.
// 영상은 assets/video-mock 의 샘플 루프(그림)이고, 음성은 실제 TTS 음성을 따로 재생한다.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { uid } from '@shared/defaults';
import type { ClipSource, StreamSessionInfo, VideoAvatarSettings, VideoProviderInfo } from '@shared/types';
import { videoCacheUrl } from './cache';
import { VideoNetworkError, type RenderJob, type VideoProvider } from './types';

const asset = (name: string) => `mcasset://assets/video-mock/${name}`;

export function mockClips(s: VideoAvatarSettings): { idle: ClipSource; talk: ClipSource } {
  const alpha = s.renderFormat === 'webm';
  const ext = alpha ? 'alpha.webm' : 'green.mp4';
  return {
    idle: { video: asset(`idle_${ext}`), loop: true, alpha, durationMs: 4000 },
    talk: { video: asset(`talk_${ext}`), loop: true, alpha, durationMs: 4000 },
  };
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      rej(new DOMException('aborted', 'AbortError'));
    });
  });

export class MockVideoProvider implements VideoProvider {
  readonly id = 'mock' as const;

  info(): VideoProviderInfo {
    return {
      id: 'mock',
      label: '테스트용 목업',
      configured: true,
      streaming: true,
      render: true,
      gestures: false,
      emotions: false,
      transparentWebm: true,
      notes: ['API 키 없이 흐름을 확인하는 용도입니다. 화면의 인물은 실제 AI 휴먼이 아닌 샘플 그림입니다.'],
    };
  }

  renderKey(s: VideoAvatarSettings): string {
    return `mock|${s.renderFormat}`;
  }

  async render(job: RenderJob, signal?: AbortSignal): Promise<ClipSource> {
    if (job.settings.mockOffline) throw new VideoNetworkError('목업: 네트워크 장애 상태 (설정에서 끌 수 있음)');
    // 렌더링 대기 흉내
    job.onProgress?.('목업 렌더링 중');
    await sleep(600, signal);
    const { idle, talk } = mockClips(job.settings);
    if (job.kind === 'idle') return idle;
    const wav = path.join(job.dir, `${job.key}.${job.audioMime === 'audio/mpeg' ? 'mp3' : 'wav'}`);
    await fs.mkdir(job.dir, { recursive: true });
    await fs.writeFile(wav, job.audio);
    return { ...talk, audio: videoCacheUrl(wav), durationMs: job.durationMs };
  }

  async startSession(s: VideoAvatarSettings): Promise<StreamSessionInfo> {
    if (s.mockOffline) throw new VideoNetworkError('목업: 네트워크 장애 상태라 실시간 세션에 연결할 수 없습니다.');
    await sleep(300);
    return { kind: 'mock', sessionId: uid('mock_'), ...mockClips(s) };
  }

  async stopSession(): Promise<void> {
    /* 없음 */
  }
}
