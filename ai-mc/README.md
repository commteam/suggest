# AI 사회자 (AI MC)

행사장 모니터에 정장 차림의 3D 여성 사회자를 띄우고, 운영자가 입력하거나 큐시트로 준비한 대사를 읽게 하는 Windows 데스크톱 프로그램입니다.

- **모니터 A (사회자 화면)**: 배경이 투명한(누끼) 전신 캐릭터. 말할 때 입 모양·표정·손동작이 함께 움직이고, 쉬는 동안에도 눈 깜빡임·호흡·미세한 흔들림·시선 이동·체중 이동을 계속합니다. 왼쪽 가슴에 아주그룹 CI 배지를 답니다.
- **모니터 B (컨트롤 패널)**: 실시간 입력, 큐시트, 진행 상태, 설정.

> 현재 캐릭터는 **임시 마네킹**입니다. 실제 모델(GLB)을 `character` 폴더에 넣으면 그대로 바뀝니다(아래 "캐릭터 모델 바꾸기").

---

## 1. 설치와 실행

### 설치 파일로 (운영 PC)

1. `AI-MC-Setup-x.y.z.exe` 실행 → 설치 위치 선택 → 바탕화면 "AI 사회자" 실행
2. 처음 실행하면 컨트롤 패널 **설정 → API 키**에 Azure Speech 키를 넣습니다(없으면 Windows 내장 음성으로 동작).
3. **설정 → 화면**에서 사회자 화면을 띄울 모니터를 고릅니다(기본: 주 모니터가 아닌 모니터).

### 설치 파일 만들기

Windows PC에서 (Node.js 20 이상):

```bash
cd ai-mc
```

```bash
npm ci
```

```bash
npm run dist:win
```

`ai-mc/dist/AI-MC-Setup-0.1.0.exe`가 생깁니다. GitHub에서는 **Actions → "ai-mc Windows installer" → Run workflow**로도 만들 수 있습니다(결과물은 실행 기록의 Artifacts).

> Linux/macOS에서 Windows 설치 파일을 만들려면 32비트 wine이 필요합니다. Windows PC나 위 워크플로를 쓰는 편이 간단합니다.

### 개발 모드

```bash
npm install
```

```bash
npm run dev
```

| 명령 | 내용 |
|---|---|
| `npm run dev` | 개발 실행(코드 수정 시 자동 새로고침) |
| `npm run build` | `out/`에 빌드 |
| `npm run typecheck` | 타입 검사 |
| `npm test` | 단위 테스트(대사 태그 해석, 제스처 계획, WAV 디코딩) |
| `npm run smoke -- <출력폴더>` | 빌드 결과를 실제로 띄워 스크린샷을 찍는 점검(Playwright, 모니터 1대 테스트 모드 + 테스트 음성) |

모니터가 1대뿐이면 **설정 → 화면 → 모니터 1대 테스트 모드**를 켜세요. 사회자 창이 화면 오른쪽 40%에 뜹니다.

---

## 2. 사용법

### 실시간 입력

- 입력 후 **Ctrl+Enter** 또는 **읽기**. 첫 문장을 합성하는 즉시 말하기 시작하고, 나머지 문장은 말하는 동안 합성합니다.
- 말하는 중에 새 대사가 오면: **대기열**(이어서 읽기) / **즉시 끊고 읽기** 중 선택. `Ctrl+Shift+Enter`는 설정의 반대로 동작합니다.
- **표정·동작 버튼**: 대사 없이 바로 표정을 바꾸거나 손동작을 합니다.

### 큐시트

- 행사별로 큐시트를 여러 개 만들 수 있습니다(새 시트·이름 변경·삭제·JSON 가져오기/내보내기).
- 각 항목: 제목, 대사, 감정, 첫 제스처, 속도(비우면 전역 설정).
- **저장하면 음성을 미리 합성**해 디스크에 캐시합니다. "준비됨" 표시가 된 항목은 클릭 즉시(목표 0.3초 이내) 재생되고, 인터넷이 끊겨도 재생됩니다.
- 항목을 **클릭하면 바로 재생**, 끌어서 순서 변경, 복제, 삭제. 파란 테두리는 "다음 큐", 빨간 테두리는 지금 읽는 항목입니다.
- **Space / PageDown**: 다음 큐 재생, **PageUp**: 다음 큐 표시를 한 칸 위로.

큐시트 JSON 형식(가져오기 시 문자열 배열도 됩니다):

```json
{
  "name": "기념식",
  "items": [
    { "title": "오프닝", "text": "[gesture:정중한인사] 안녕하십니까.", "emotion": "bright", "gesture": "", "rate": null }
  ]
}
```

`emotion`: `neutral` `bright` `serious` `grateful` `surprised` / `gesture`: `bow_light` `bow_formal` `welcome` `introduce` `beat` `applause` `thanks` `enumerate` `closing` (빈 문자열 = 자동)

### 대사 태그 (수동 지정이 항상 우선)

| 태그 | 의미 |
|---|---|
| `[gesture:소개]` | 이 위치에서 제스처. 환영·소개·강조·박수·감사·열거·마무리·목례·정중한인사·없음 (영문 id도 가능) |
| `[emotion:밝음]` | 이후 문장의 표정. 기본·밝음·진지·감사·놀람 |
| `[pause:500]` | 0.5초 쉼 |

태그가 없으면 키워드 규칙(환영, 소개합니다, 감사, 첫째·둘째, 박수 등)으로 제스처와 감정을 고릅니다. 같은 제스처를 연달아 쓰지 않고, 단어가 발음되는 시점에 맞춰 0.3~0.5초에 걸쳐 자연스럽게 섞습니다.

### 단축키

| 키 | 동작 |
|---|---|
| Ctrl+Enter | 입력한 대사 읽기 |
| Esc | 정지 |
| Ctrl+Space | 일시정지 / 재개 |
| Space, PageDown | 다음 큐 재생(입력란 밖에서) |
| PageUp | 다음 큐 표시 위로 |
| Ctrl+S (편집 중) | 큐 저장 |

### 상태 표시

현재 문장, 진행률, 대기열 수, **시작 지연**(읽기 요청부터 소리가 날 때까지 ms), 음성 엔진 연결 상태, 사회자 화면 미리보기(1초 간격).

---

## 3. 음성(TTS)

| 엔진 | 입 모양 | 비고 |
|---|---|---|
| **Azure Speech** (권장) | viseme 이벤트로 정확 | 기본 목소리 `ko-KR-SunHiNeural`. 키 + 지역(예: `koreacentral`) 필요 |
| Windows 내장 음성(SAPI) | viseme 이벤트 | 오프라인. 한국어 음성이 설치된 Windows에서 동작 |
| ElevenLabs | 글자 타이밍 → 한글 자모 추정 | API 키 |
| Google Cloud TTS | 음량 분석 | API 키 |
| Naver CLOVA Voice | 음량 분석 | Client ID/Secret |
| 테스트용 가상 음성 | 추정 | 키 없이 동작 점검용 |

- **네트워크 오류 시 대체**: 주 엔진이 연결되지 않으면 지정한 엔진(기본: Windows 내장)으로 자동 전환하고 알림을 띄웁니다.
- 음성 캐시는 `엔진 + 목소리 + 속도 + 높낮이 + 문장` 기준입니다. 목소리나 속도를 바꾸면 큐시트를 자동으로 다시 합성합니다(볼륨은 해당 없음).
- 오디오 출력 장치를 따로 고를 수 있습니다(설정 → 음성 → 출력 장치).

### API 키

컨트롤 패널 **설정 → API 키**에 넣습니다. 키는 이 PC에만 저장되며 Windows DPAPI(Electron safeStorage)로 암호화됩니다. 환경 변수도 인식합니다: `AZURE_SPEECH_KEY`, `ELEVENLABS_API_KEY`, `GOOGLE_TTS_API_KEY`, `CLOVA_CLIENT_ID`, `CLOVA_CLIENT_SECRET`, `ANTHROPIC_API_KEY`.

---

## 4. Claude 문맥 분석 (선택, 기본 꺼짐)

**설정 → AI 제스처**에서 켜면 Claude가 문장별 감정·제스처·강조 단어를 고릅니다(모델 기본값 `claude-opus-5-5`, 낮은 추론 강도로 빠르게 응답).

- 큐시트는 저장 시 미리 분석해 결과를 시트 JSON에 함께 저장하므로, 행사 중에는 네트워크 없이 그 결과를 씁니다.
- 실시간 입력은 1.5초 안에 응답이 없으면 기다리지 않고 규칙 기반으로 진행합니다. 음성 합성은 분석과 동시에 시작합니다.
- 분석 요청이 안전 정책으로 거절되면 서버 측 대체 모델로 자동 재시도합니다(`fallbacks: "default"`).
- 수동 태그 > 큐 항목 지정 > Claude 분석 > 키워드 규칙 순으로 우선합니다.

---

## 5. 화면 출력과 크로마키

**설정 → 화면 → 배경**

- **투명(누끼)**: 사회자 창이 항상 위에 뜨고 캐릭터 외 영역은 투명합니다. "마우스 클릭 통과"를 켜면 아래 화면을 그대로 조작할 수 있습니다.
- **크로마 그린/블루/사용자 색**: OBS·vMix 등에서 창 캡처 후 크로마키 필터를 적용합니다. 이때는 바닥 그림자를 숨깁니다.
- **품질**: 높음/보통/낮음(내장 그래픽용: 그림자 끄기·렌더 해상도 축소).

---

## 6. 캐릭터 모델 바꾸기

**설정 → 캐릭터·배지 → 에셋 폴더 열기**(`%APPDATA%\AI MC\assets`). 이 폴더의 파일이 설치 폴더의 기본 파일보다 우선합니다.

1. `character/model.glb`를 넣고 **캐릭터 다시 불러오기**.
2. 진단 칸에서 인식된 본·표정 모프와 경고를 확인합니다.

권장 모델: 휴머노이드 본 + 손가락 본 + 얼굴 블렌드셰이프.

- **본 이름**: Mixamo(`mixamorig:Hips`…), Ready Player Me/Avaturn, VRoid(VRM), Character Creator 4, Unreal 마네킹 이름을 자동 인식합니다. 인식 안 되는 본만 `character.config.json`의 `bones`에 적습니다. 예: `"bones": { "upperChest": "Chest_02" }`
- **얼굴**: ARKit 52 블렌드셰이프(`jawOpen`, `mouthFunnel`, `eyeBlinkLeft`…) 또는 Oculus viseme(`viseme_aa`…). `visemeTarget: "auto"`가 자동으로 고릅니다. 이름이 다르면 `morphs`에 매핑합니다. 예: `"morphs": { "jawOpen": "Mouth_Open" }`
- T-포즈와 A-포즈 모두 됩니다(자세는 캐릭터 기준 방향으로 계산).

### character.config.json

| 키 | 설명 |
|---|---|
| `model` | 모델 파일 이름(`character/` 기준) |
| `transform.autoHeight` | 키를 이 높이(m)로 맞춤. 0이면 원본 크기 × `scale` |
| `transform.rotationY`, `offset` | 정면이 다른 모델 보정 |
| `bones`, `morphs` | 이름 매핑(위 참고) |
| `visemeTarget` | `auto` / `arkit` / `oculus` |
| `visemeMap` | viseme(0~21)별 블렌드셰이프 값 덮어쓰기 |
| `emotions` | 감정별 블렌드셰이프 값 덮어쓰기 |
| `eyes` | 눈 본/모프 사용 여부, 최대 시선 각도 |
| `badge` | 배지 이미지·부착 본·위치·각도·크기·금속 질감 |
| `pose.armsOut`, `handHeight`, `fingerCurl` | 기본 손 모은 자세 미세 조정(체형 차이 보정) |
| `clips.gestures` | 외부 애니메이션을 제스처에 연결. 예: `"welcome": "animations/welcome.glb"` (상체만 적용) |
| `clips.idle` | 대기 동작 변형 클립 목록 |

### 외부 애니메이션(Mixamo 등)

`animations/`에 `.glb`/`.fbx`를 넣고 `clips`에 연결합니다. 상체에만 적용되고 다리는 대기 동작과 발 고정(IK)을 유지합니다. 연결하지 않은 제스처는 내장 절차적 제스처를 씁니다.

---

## 7. CI 배지

- `assets/ci/ajou_ci.png`(투명 PNG, **공식 파일**)를 그대로 씁니다. 프로그램은 로고를 그리거나 변형하지 않고, 투명 여백만 잘라 낸 뒤 금속 테두리 판 위에 붙입니다.
- 파일이 없으면 회색 "CI" 자리표시 배지가 보입니다. 에셋 폴더의 `ci/`에 파일을 넣고 **캐릭터 다시 불러오기**를 누르세요.
- 착용자 **왼쪽 가슴**(관객이 볼 때 오른쪽)의 가슴 본에 붙어 몸과 함께 움직입니다. 위치·각도·크기는 **설정 → 캐릭터·배지**에서 조정합니다. 좌우 반전을 켜도 로고는 뒤집히지 않습니다.

---

## 8. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 사회자 창이 안 보임 | 설정 → 화면에서 모니터 지정 / 1대 테스트 모드. 모니터를 연결하거나 뺄 때는 자동으로 다시 배치합니다 |
| 투명 배경이 검게 나옴 | 그래픽 드라이버 업데이트, 또는 크로마키 배경 사용 |
| 끊기거나 느림 | 품질 "낮음", 바닥 그림자 끄기. FPS 표시로 확인 |
| 음성이 안 나옴 | 상태의 연결 표시, API 키, Azure 지역. 출력 장치 선택 |
| "키 미설정" | 설정 → API 키 |
| 큐 항목 "오류" | 마우스를 올리면 원인 표시. 편집 → 저장으로 다시 합성 |
| 시작이 0.3초보다 느림 | 항목이 "준비됨"인지 확인(미리 합성). 상태의 "시작 지연" 값 확인. 그래픽 성능이 낮으면 품질을 낮춤 |
| 사회자 창이 멈춤 | 자동으로 다시 띄웁니다. 반복되면 `AI_MC_DISABLE_GPU=1` 환경 변수로 소프트웨어 렌더링 |

데이터 위치: `%APPDATA%\AI MC\` (settings.json, secrets.json, cue-sheets\, tts-cache\, assets\).

---

## 9. 구조

```
ai-mc/
  src/main/        Electron 메인: 창·모니터, 설정/키 저장, 큐시트, 음성 엔진(합성·캐시·대체)
  src/preload/     렌더러에 허용된 IPC만 노출
  src/stage/       사회자 화면: Three.js 장면, 캐릭터 로딩·본 매핑, 배지,
                   애니메이션 계층(대기·호흡·시선·립싱크·표정·제스처·다리 IK), 오디오 재생
  src/control/     컨트롤 패널(React)
  src/tts/         TTS 공급자(Azure, SAPI, ElevenLabs, Google, CLOVA, 테스트), 캐시
  src/nlp/         대사 태그 해석, 키워드 규칙, 제스처 계획, Claude 분석
  assets/          기본 자산(캐릭터 설정, CI, 애니메이션, HDRI)
  cue-sheets/      예제 큐시트(첫 실행 시 복사)
  docs/            대안 구성(MetaHuman) 문서
```

언리얼 MetaHuman + Pixel Streaming으로 품질을 높이는 대안은 [docs/METAHUMAN.md](docs/METAHUMAN.md)를 참고하세요.
