# 대안 구성: Unreal Engine MetaHuman + Pixel Streaming

1차 구현(Electron + Three.js)은 설치가 쉽고 일반 사무용 PC에서도 돌아가는 대신, 사람처럼 보이는 정도에 한계가 있습니다. 실사에 가까운 사회자가 필요하면 아래 구성으로 사회자 화면만 언리얼로 바꾸고, **컨트롤 패널·큐시트·음성 합성·제스처 계획은 지금 코드를 그대로 재사용**할 수 있습니다.

## 구성도

```
[컨트롤 패널 (기존 React)] ──IPC──> [Electron 메인 (기존)]
                                       │  대사 → 문장 분할 → 제스처/감정 계획 (src/nlp)
                                       │  TTS 합성 + viseme/단어 타이밍 + 캐시 (src/tts)
                                       ▼
                         WebSocket (JSON: SpeechChunk + 오디오)
                                       ▼
                     [Unreal Engine 5 앱 - MetaHuman 사회자]
                       · 오디오 재생 (Sound Wave Procedural)
                       · viseme → MetaHuman 얼굴 커브(Pose Asset)
                       · 제스처 → 상체 Montage (Layered Blend per Bone)
                       · 대기: Control Rig 호흡/시선/깜빡임 + Idle 변형
                       · CI 배지: 가슴 소켓에 붙인 Static Mesh (공식 PNG 텍스처)
                                       ▼
              (a) 전체 화면 창으로 모니터 A에 직접 출력 (투명/크로마)
              (b) Pixel Streaming → 브라우저/OBS (원격 송출, 컨트롤 패널 미리보기)
```

## 바뀌는 부분 / 그대로인 부분

| 영역 | Three.js 버전 | MetaHuman 버전 |
|---|---|---|
| 캐릭터 | GLB + 자동 본/모프 매핑 | MetaHuman Creator로 제작, 정장은 별도 의상 메시 |
| 립싱크 | Azure viseme → ARKit 블렌드셰이프 | 같은 viseme 타임라인 → MetaHuman 얼굴 커브(ARKit 호환 커브 이름 사용 가능). 품질을 더 원하면 Audio2Face 또는 MetaHuman Animator로 오디오 기반 생성 |
| 표정 | 블렌드셰이프 프리셋 | Pose Asset 프리셋(기본/밝음/진지/감사/놀람) + 미세표정 커브 노이즈 |
| 제스처 | 절차적 키프레임/외부 클립 | 모션캡처 Montage(인사, 환영, 소개 등)를 상체 슬롯에 재생, 0.3~0.5초 블렌드 |
| 대기 동작 | 코드(노이즈/스프링) | Control Rig + Idle 애니메이션 블렌드 스페이스 |
| 음성·캐시·큐시트·태그·Claude 분석 | src/main, src/tts, src/nlp | **그대로 재사용** |
| 출력 | 투명 창 / 크로마 | 투명 창(UE 5.x `bUseTransparentWindow` 설정 또는 크로마), Pixel Streaming |

## 연동 방식

Electron 메인의 `toStage(...)` 호출 지점(`src/main/index.ts`)에 WebSocket 송신을 하나 더 두면 됩니다. 메시지는 현재 IPC와 같은 형식을 씁니다.

```json
{ "type": "utteranceBegin", "utteranceId": "utt_x", "total": 2, "text": "..." }
{ "type": "chunk", "utteranceId": "utt_x", "index": 0, "text": "...", "emotion": "bright",
  "gestures": [{ "gesture": "welcome", "charIndex": 12 }], "visemes": [{ "t": 0, "id": 0 }, ...],
  "words": [{ "t": 120, "dur": 300, "charIndex": 0, "length": 3, "text": "안녕" }],
  "audioBase64": "...", "audioMime": "audio/wav" }
{ "type": "stop" }  { "type": "pause" }  { "type": "resume" }
```

언리얼 쪽은 재생 이벤트(`utteranceStart`, `chunkStart`, `progress`, `utteranceEnd`)를 같은 소켓으로 돌려보내면 기존 상태 표시·다음 큐·대기열 로직이 그대로 동작합니다.

## 하드웨어와 비용

- **GPU**: RTX 3070 이상 권장(MetaHuman LOD0, 1080p 60fps). Pixel Streaming 원격 송출 시 NVENC 필요.
- **개발 기간**(대략): MetaHuman 제작·의상 1~2주, 애니메이션 블루프린트·립싱크 연동 2~3주, 제스처 모션캡처/정리 1~2주, Pixel Streaming·설치본 1주.
- **라이선스**: Unreal Engine EULA(매출 기준 로열티 조건 확인), MetaHuman은 언리얼 엔진 안에서 렌더링하는 조건으로 사용 가능. 행사용 내부 사용이면 일반적으로 문제없으나 배포 형태에 따라 법무 확인 권장.

## 권장 진행 순서

1. 지금의 Electron 버전으로 행사 운영 흐름(큐시트·단축키·음성 캐시)을 먼저 확정합니다.
2. 같은 대본으로 MetaHuman 시제품을 만들어 립싱크·제스처 품질을 비교합니다.
3. 품질 차이가 행사 성격상 의미 있으면 사회자 화면만 언리얼 앱으로 교체합니다(컨트롤 패널은 유지).

## 위험 요소

- 설치 용량(수 GB)과 GPU 의존. 행사장 PC 사양을 미리 확보해야 합니다.
- 투명 창 출력은 언리얼에서 설정·드라이버 영향을 많이 받으므로 크로마키 송출을 기본으로 계획하는 편이 안전합니다.
- CI 배지는 언리얼에서도 공식 PNG를 텍스처로만 쓰고 로고 형태를 다시 그리지 않아야 합니다.
