// (선택) Claude API로 문장별 감정·제스처·강조어를 태깅한다. Main 프로세스에서만 실행.
// 실패하거나 시간이 초과되면 null 을 돌려주고, 호출 측은 규칙 기반으로 폴백한다.

import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { EMOTIONS, GESTURES, type SentenceAnalysis } from '@shared/types';

const AnalysisSchema = z.object({
  sentences: z.array(
    z.object({
      sentence: z.string(),
      emotion: z.enum(EMOTIONS),
      gesture: z.enum([...GESTURES, 'none']),
      emphasis_words: z.array(z.string()),
    }),
  ),
});

const SYSTEM = `당신은 한국어 행사 사회자(MC)의 연출 감독입니다. 3D 여성 사회자가 대사를 읽을 때 쓸 감정과 제스처를 문장마다 정합니다.

감정(emotion): neutral(기본, 옅은 미소), bright(밝음), serious(진지), grateful(감사), surprised(놀람)
제스처(gesture):
- bow_light: 가벼운 목례 (가벼운 인사, "반갑습니다")
- bow_formal: 정중한 인사 (행사 첫 인사, 공식 인사)
- welcome: 두 팔을 벌려 환영
- introduce: 손바닥을 위로 해 한쪽을 가리키며 사람·순서를 소개 ("모시겠습니다")
- beat: 한 손으로 리듬을 주는 강조
- applause: 박수 유도 ("큰 박수 부탁드립니다")
- thanks: 가슴에 손을 얹고 감사
- enumerate: 양손으로 항목을 열거 ("첫째, 둘째")
- closing: 손을 모으고 목례하며 마무리
- none: 제스처 없음

원칙:
- 실제 전문 사회자처럼 절제합니다. 전체 문장의 절반 이상은 none 또는 beat 여야 합니다.
- 같은 제스처를 연속된 두 문장에 쓰지 않습니다.
- 안내·안전·추모처럼 무거운 내용은 serious 와 none 을 씁니다.
- emphasis_words 는 문장에 실제로 있는 단어(어절 그대로)만 0~2개 고릅니다.
- sentence 는 입력 문장을 한 글자도 바꾸지 말고 그대로 돌려줍니다.`;

export interface TaggerOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
}

export async function tagSentencesWithClaude(
  sentences: string[],
  opts: TaggerOptions,
): Promise<SentenceAnalysis[] | null> {
  const list = sentences.filter((s) => s.trim());
  if (!list.length || !opts.apiKey) return null;
  const client = new Anthropic({ apiKey: opts.apiKey, timeout: opts.timeoutMs, maxRetries: 0 });
  try {
    const res = await client.beta.messages.parse({
      model: opts.model,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(AnalysisSchema) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `다음 사회자 대사의 각 문장을 분석하세요.\n\n${list.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
        },
      ],
    });
    if (res.stop_reason === 'refusal' || !res.parsed_output) return null;
    return res.parsed_output.sentences;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('Claude API 키가 올바르지 않습니다.');
    if (err instanceof Anthropic.RateLimitError) console.warn('[claude] rate limited');
    else if (err instanceof Anthropic.APIConnectionError) console.warn('[claude] network error');
    else if (err instanceof Anthropic.APIError) console.warn(`[claude] API error ${err.status}: ${err.message}`);
    else console.warn('[claude] tagging failed', err);
    return null;
  }
}
