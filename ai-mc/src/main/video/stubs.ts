// 다음 단계에서 붙일 공급자들. 인터페이스(VideoProvider)만 맞추면 컨트롤 패널·큐시트·단축키는 그대로 동작한다.
// 각 서비스 확인 결과(2026-12)는 docs/AI_HUMAN_PROVIDERS.md 참고.

import type { VideoAvatarSettings, VideoProviderId, VideoProviderInfo } from '@shared/types';
import type { SecretGetter, VideoProvider } from './types';

class PlannedProvider implements VideoProvider {
  constructor(
    readonly id: VideoProviderId,
    private label: string,
    private keys: Parameters<SecretGetter['get']>[0][],
    private secrets: SecretGetter,
    private notes: string[],
  ) {}

  info(_s: VideoAvatarSettings): VideoProviderInfo {
    const hasKeys = this.keys.every((k) => !!this.secrets.get(k));
    return {
      id: this.id,
      label: this.label,
      configured: false,
      reason: `${this.label} 연동은 아직 구현되지 않았습니다${hasKeys ? ' (키는 저장됨)' : ''}.`,
      streaming: false,
      render: false,
      gestures: false,
      emotions: false,
      transparentWebm: false,
      notes: this.notes,
    };
  }

  renderKey(): string {
    return this.id;
  }
}

export function plannedProviders(secrets: SecretGetter): VideoProvider[] {
  return [
    new PlannedProvider('deepbrain', 'DeepBrain AI', ['deepbrainAppId', 'deepbrainUserKey'], secrets, [
      '한국어 기본 지원, AI Human Web SDK 로 실시간 발화 + 제스처 클립(ClipSet) 지정이 가능합니다.',
      '구현 예정: appId/userKey → 토큰 발급, AIPlayer 를 Stage 에 붙이고 preload 로 큐 대사를 미리 준비.',
    ]),
    new PlannedProvider('tavus', 'Tavus', ['tavusKey'], secrets, [
      'CVI(Daily WebRTC)의 Echo 모드(conversation.echo)로 LLM 없이 입력 문장 그대로 읽기 가능, 한국어(ko) 지원.',
      '전신 구도·그린스크린 지원은 확인되지 않았습니다.',
    ]),
    new PlannedProvider('did', 'D-ID', ['didKey'], secrets, [
      'Talks/Clips Streams 는 레거시, 현재는 Agents Streams 사용. 주로 상반신 구도.',
    ]),
  ];
}
