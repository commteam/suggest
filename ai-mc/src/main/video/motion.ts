// 대본 태그([gesture:소개], [emotion:밝음]) → 각 AI 휴먼 서비스의 제스처/감정 지정 형식.
// 서비스가 지원하지 않으면 빈 값을 돌려주고, 호출하는 쪽은 그냥 무시한다.

import type { ChunkPlan, Emotion, GestureId, VideoAvatarSettings, VideoProviderId } from '@shared/types';

/** HeyGen motion_prompt (Avatar 6 / Avatar V) 에 넣을 영어 묘사 */
const GESTURE_PROMPT: Record<GestureId, string> = {
  bow_light: 'gives a light, polite nod of the head',
  bow_formal: 'bows respectfully from the waist with hands together in front',
  welcome: 'opens both arms outward in a warm welcoming gesture',
  introduce: 'extends one open palm to the side as if introducing a guest',
  beat: 'makes a small emphatic hand gesture on the key word',
  applause: 'raises both hands and gestures to invite applause from the audience',
  thanks: 'places one hand lightly on the chest in gratitude',
  enumerate: 'counts points on her fingers',
  closing: 'brings both hands together calmly in front of the body',
};

const EMOTION_PROMPT: Record<Emotion, string> = {
  neutral: 'calm, composed, professional expression',
  bright: 'bright, cheerful expression with a friendly smile',
  serious: 'serious, respectful expression',
  grateful: 'warm, grateful expression with a gentle smile',
  surprised: 'lively, pleasantly surprised expression',
};

export interface MotionSpec {
  /** 문장 순서대로의 감정 */
  emotions: Emotion[];
  /** 문장 순서대로 등장하는 제스처 */
  gestures: GestureId[];
}

export function motionFromPlans(plans: ChunkPlan[]): MotionSpec {
  return {
    emotions: plans.map((p) => p.emotion),
    gestures: plans.flatMap((p) => p.gestures.map((g) => g.gesture)),
  };
}

/** 가장 많이 나온 감정 (동률이면 앞에 나온 것), neutral 은 다른 감정이 있으면 뒤로 */
export function dominantEmotion(emotions: Emotion[]): Emotion {
  const count = new Map<Emotion, number>();
  for (const e of emotions) count.set(e, (count.get(e) ?? 0) + (e === 'neutral' ? 0.5 : 1));
  let best: Emotion = 'neutral';
  let n = 0;
  for (const [e, c] of count) if (c > n) [best, n] = [e, c];
  return best;
}

/** HeyGen 영상 API 의 motion_prompt. Avatar IV 의 영상 아바타는 지원하지 않으므로 null. */
export function heygenMotionPrompt(spec: MotionSpec, engine: VideoAvatarSettings['renderEngine'], kind: 'cue' | 'idle'): string | null {
  if (engine === 'avatar_iv') return null;
  if (kind === 'idle') {
    return 'Stands still facing the camera with a calm, pleasant expression, subtle natural breathing and occasional blinking, hands resting together in front. No speaking gestures.';
  }
  const parts = [`A professional female event host speaking to an audience with a ${EMOTION_PROMPT[dominantEmotion(spec.emotions)]}.`];
  const uniq = [...new Set(spec.gestures)].slice(0, 4);
  if (uniq.length) parts.push(`During the speech she ${uniq.map((g) => GESTURE_PROMPT[g]).join(', then ')}.`);
  parts.push('Natural, restrained body language suitable for a formal ceremony.');
  return parts.join(' ');
}

/** 공급자별로 제스처/감정을 전달할 수 있는지 (UI 표시와 무시 여부 판단용) */
export const MOTION_SUPPORT: Record<VideoProviderId, { live: boolean; render: boolean; note: string }> = {
  mock: { live: false, render: false, note: '목업은 제스처/감정을 표현하지 않습니다.' },
  heygen: {
    live: false,
    render: true,
    note: '실시간(LiveAvatar LITE)은 제스처·감정 지정 API가 없어 무시합니다. 사전 렌더링은 Avatar 6 / Avatar V 엔진에서 motion_prompt 로 전달합니다.',
  },
  deepbrain: { live: true, render: true, note: 'AI Human SDK 의 제스처 클립(ClipSet)으로 매핑 예정입니다.' },
  tavus: { live: false, render: false, note: 'Echo 모드는 제스처/감정 지정이 없어 무시합니다.' },
  did: { live: false, render: false, note: '제스처 지정은 지원하지 않아 무시합니다.' },
};
