# AI 휴먼 영상 서비스 비교 (공식 문서 확인: 2026-12-11)

AI 휴먼 서비스의 API는 자주 바뀝니다. 아래 내용은 2026년 12월 11일에 각 서비스의 공식 문서에서 확인한 것입니다. 계약이나 구현 전에 링크된 문서를 다시 확인하세요.
"확인 안 됨"은 공식 문서에서 근거를 찾지 못했다는 뜻이고, "안 된다"는 뜻이 아닙니다. 영업 담당자에게 문의해 확인해야 합니다.

## 한눈에 보기

| 항목 | HeyGen (LiveAvatar + 영상 API) | DeepBrain AI | Tavus | D-ID |
| --- | --- | --- | --- | --- |
| 한국어 음성 | **가능.** 우리 TTS(Azure ko-KR) 음성을 그대로 보냄 | **가능.** 한국어 기본 지원 | **가능.** 42개 언어에 `ko` 포함 | 가능할 것으로 보임(Microsoft 음성). 세부는 확인 안 됨 |
| 한국어 립싱크 | **가능.** 음성 신호로 입을 맞추므로 언어와 무관 | **가능** | 가능(Echo 오디오 모드) | 음성 기반 립싱크. 한국어 품질은 확인 안 됨 |
| 입력 문장 그대로 읽기 (LLM 없이) | **가능.** LITE 모드에 음성을 직접 보냄(FULL 모드는 `avatar.speak_text`) | 가능(SDK 발화 명령) | **가능.** Echo 모드 `conversation.echo` | 가능(Agents `speak()`) |
| 전신 구도 | **가능.** 맞춤 아바타는 전신·반신·근접 중 촬영할 때 정함 | 전신 모델 있음(모델에 따라 다름) | 확인 안 됨 | 주로 상반신 |
| 투명/그린스크린 | 영상 API `output_format: "webm"`(매팅 학습 아바타) 또는 그린 배경 MP4. 실시간은 그린스크린 아바타 + 크로마키 | 확인 안 됨 | 확인 안 됨 | 확인 안 됨 |
| 제스처·감정 지정 | 실시간(LITE): **없음 → 무시.** 영상 API: Avatar 6 / Avatar V 의 `motion_prompt`(자연어) | **있음.** AIClipSet(발화+제스처, 제스처만) | 없음(Echo) | 없음 |
| 실시간 방식 | LiveKit(WebRTC) + WebSocket 명령 | Web SDK v2 스트리밍 | Daily(WebRTC) | WebRTC (Agents Streams) |
| 이 프로그램 구현 상태 | **구현됨(1순위).** 실제 키로는 아직 시험 안 함 | 확장 지점만 있음 | 확장 지점만 있음 | 확장 지점만 있음 |

## HeyGen

### 실시간 입력: LiveAvatar LITE 모드 (`api.liveavatar.com`)
- 흐름:
  1. `POST /v1/sessions/token` (`X-API-KEY`, `mode: "LITE"`, `avatar_id`, `video_settings.quality`)
  2. `POST /v1/sessions/start` (`Authorization: Bearer <session_token>`)
  3. 응답의 `livekit_url` / `livekit_client_token` 으로 영상을 받고, `ws_url` WebSocket 으로 명령을 보냄
  4. 끝낼 때 `POST /v1/sessions/stop`
- **입력한 문장을 그대로 읽게 하는 방법**: 프로그램이 Azure로 한국어 음성을 먼저 만듭니다. 이를 PCM 16비트 / 24kHz / 모노로 바꿔 약 1초 단위의 `agent.speak` 로 보내고, `agent.speak_end` 로 마무리합니다. LLM을 거치지 않으므로 바꿔 말하지 않습니다.
- 발화 하나는 첫 `agent.speak` 의 `event_id`(UUID)로 식별됩니다. 응답 이벤트 `agent.speak_started` / `agent.speak_ended` / `agent.speak_interrupted` 의 `source_event_id` 로 어느 발화인지 맞춥니다.
- 정지는 `agent.interrupt`. 5분 동안 아무 활동이 없으면 세션이 닫히므로 `session.keep_alive` 를 보냅니다(프로그램은 60초마다 보냄).
- 비용: LITE 모드는 1분당 1크레딧(FULL 모드는 2크레딧)이고, 연결해 둔 동안 계속 차감됩니다. 샌드박스 세션(`is_sandbox`)은 무료지만 시간 제한이 짧습니다. 그래서 자동 연결은 기본으로 꺼 두었습니다.
- 제스처·감정 지정 API는 없습니다. 태그는 무시합니다.
- 그린스크린 스튜디오 아바타가 있습니다(예: "Alessandra in Black Suit"). 공식 가이드도 WebGL 크로마키를 권장합니다.
- 문서:
  - https://docs.liveavatar.com/docs/lite-mode/events.md
  - https://docs.liveavatar.com/docs/lite-mode/lifecycle.md
  - https://docs.liveavatar.com/docs/lite-mode/configuration.md
  - https://docs.liveavatar.com/api-reference/sessions/create-session-token.md
  - https://docs.liveavatar.com/api-reference/sessions/start-session.md
  - https://docs.liveavatar.com/api-reference/sessions/stop-session.md
  - https://docs.liveavatar.com/docs/core-concepts/avatars.md
  - https://docs.liveavatar.com/docs/guides/change-background.md

### 큐시트 사전 렌더링: HeyGen 영상 API v3 (`api.heygen.com`)
- 흐름:
  1. 문장별 음성을 쉼과 함께 하나로 이은 WAV 를 `POST /v3/assets` 로 올림
  2. `POST /v3/videos` 로 영상 생성 요청: `type: "avatar"`, `avatar_id`, `audio_asset_id`, `resolution: "1080p"`, `aspect_ratio`, `output_format`
  3. `GET /v3/videos/{id}` 를 `status: "completed"` 가 될 때까지 확인
  4. `video_url` 에서 받아 로컬 캐시에 저장
- 배경:
  - `output_format: "webm"`: 투명 배경. 매팅(matting) 학습된 영상 아바타만 되고, `background` 와 같이 쓸 수 없음
  - 그 밖의 아바타: `mp4` + `background: {type: "color", value: "#00b140"}` 로 만든 뒤 프로그램이 크로마키로 배경을 지움
- 엔진:
  - `engine` 을 생략하면 Avatar IV
  - `{type: "heygen-avatar-6"}`: Avatar 6
  - `{type: "avatar_v"}`: Avatar V
  - `motion_prompt` 는 영상 아바타에서 Avatar 6 / Avatar V 일 때만 적용됨 → 프로그램은 이때 `[gesture:]` / `[emotion:]` 태그를 영어 동작 묘사로 바꿔 보냄
- **LiveAvatar 와 HeyGen 영상 API 의 아바타는 서로 다른 목록·ID** 입니다. 같은 사람으로 양쪽에 각각 아바타를 만들어야 합니다. 설정에도 ID 를 따로 넣습니다.
- 문서:
  - https://developers.heygen.com/docs/audio-to-video
  - https://developers.heygen.com/docs/transparent-background-videos
  - https://developers.heygen.com/docs/reference/upload-asset

## DeepBrain AI (AI Studios)
- AI Human SDK:
  - Web SDK v2 스트리밍, Windows / Unity SDK 의 AIPlayer 사용
  - 한국어 기본 지원(영·일·중 포함)
- 제스처: `AIClipSet` 으로 지정합니다. 종류는 발화만 / 발화+제스처 / 제스처만이고, preload 와 대기 상태 관리 기능이 있습니다. **네 서비스 중 실시간 제스처 지정이 가장 잘 맞습니다.**
- 인증: `appId` + `userKey` 로 토큰을 받습니다. REST 는 `app.aistudios.com/api/odin/v3`.
- 전신 모델은 모델 목록에 따라 다르고, 투명 출력은 확인하지 못했습니다.
- 문서:
  - https://docs.aistudios.com/aihuman/web-sdk
  - https://docs.aistudios.com/aihuman/web-sdk/getting-started/first-aihuman
  - https://docs.aistudios.com/aihuman/windows-sdk/aiplayer/advanced-features
  - https://docs.aistudios.com/aistudioV3/getting-started

## Tavus
- CVI(Daily WebRTC):
  - **Echo 모드**(`conversation.echo`, `modality: "text" | "audio"`)는 LLM을 거치지 않고 보낸 문장이나 음성을 그대로 말함
  - 한국어 `ko` 지원(42개 언어). `properties.languages: ["ko"]` 로 지정
- 비동기 영상 생성 API 도 있어 큐 사전 렌더링에 쓸 수 있습니다.
- 전신 구도·그린스크린은 공식 문서에서 확인하지 못했습니다.
- 문서:
  - https://docs.tavus.io/sections/conversational-video-interface/echo-mode
  - https://docs.tavus.io/sections/event-schemas/conversation-echo
  - https://docs.tavus.io/sections/conversational-video-interface/language-support
  - https://docs.tavus.io/sections/video/overview

## D-ID
- Talks / Clips Streams 는 레거시가 되었습니다(문서 2026-09 기준). 지금은 Agents SDK / Agents Streams(`agentManager.speak()`)를 씁니다.
- 주로 상반신 구도입니다. 전신 사회자 용도에는 맞지 않을 가능성이 큽니다.
- 문서: https://docs.d-id.com/reference/talks-streams-overview

## 결론과 권장
1. **1순위 HeyGen.**
   - 실시간은 LiveAvatar LITE, 큐시트는 영상 API 사전 렌더링.
   - 한국어 음성은 Azure 로 만들어 보내므로 발음·속도를 지금과 똑같이 제어합니다. 입 모양은 음성에 맞춰 움직입니다.
   - 전신 맞춤 아바타를 그린스크린에서 촬영하면 두 경로 모두 누끼를 딸 수 있습니다.
2. 실시간에도 제스처를 꼭 넣어야 한다면 **DeepBrain AI** 를 2순위로 검토하세요(ClipSet).
3. Tavus 는 Echo 모드와 한국어가 확실하지만, 전신·배경 처리 확인이 필요합니다. D-ID 는 구도 때문에 우선순위가 낮습니다.

## 프로그램에 붙이는 방법 (개발자용)
- Main 쪽:
  - `src/main/video/types.ts` 의 `VideoProvider` 를 구현합니다. 사전 렌더링은 `render`, 실시간 세션 발급은 `startSession` / `stopSession`.
  - `src/main/video/manager.ts` 의 목록에 추가합니다.
- Stage 쪽:
  - `src/stage/video/sessions.ts` 의 `StreamSession` 을 구현합니다. 문장 음성 받기(`appendAudio`), 시작/끝 이벤트, 정지를 담당합니다.
- 제스처·감정 변환은 `src/main/video/motion.ts` 에 서비스별 형식으로 추가합니다. 지원하지 않으면 무시합니다.
- 컨트롤 패널·큐시트·단축키·IPC 는 손댈 필요가 없습니다.
