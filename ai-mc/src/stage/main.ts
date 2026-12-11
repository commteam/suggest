// A 모니터: 사회자 창. 설정의 아바타 백엔드(AI 휴먼 영상 / 3D)를 골라 띄우고 IPC 를 연결한다.

import '@shared/bridge';
import { FromStage, Invoke, ToStage, type StageEvent } from '@shared/ipc';
import { DEFAULT_SETTINGS, mergeSettings } from '@shared/defaults';
import { EMOTIONS, GESTURES, type ClipRequest, type ClipSource, type Emotion, type GestureId, type Settings, type SpeechChunk } from '@shared/types';
import type { AvatarBackend } from './backends/types';
import { ThreeBackend } from './backends/three';
import { VideoBackend } from './video/backend';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const fpsEl = document.getElementById('fps') as HTMLDivElement;
const errEl = document.getElementById('stage-error') as HTMLDivElement;
const bridge = window.mc;
const send = (ev: StageEvent) => bridge?.send(FromStage.event, ev);

let settings: Settings = DEFAULT_SETTINGS;

function createBackend(s: Settings): AvatarBackend {
  if (s.avatarBackend === '3d') return new ThreeBackend(canvas, send);
  try {
    return new VideoBackend(canvas, send);
  } catch (err) {
    // WebGL2 를 못 쓰는 환경 등: 오류를 화면과 컨트롤 패널에 알린다
    errEl.textContent = `AI 휴먼 영상 화면을 만들 수 없습니다: ${(err as Error).message}`;
    errEl.style.display = 'block';
    send({ type: 'error', message: errEl.textContent });
    throw err;
  }
}

async function start(): Promise<void> {
  if (bridge) settings = mergeSettings(DEFAULT_SETTINGS, await bridge.invoke<Settings>(Invoke.settingsGet));
  const backend = createBackend(settings);
  document.body.dataset['backend'] = backend.id;

  const applySettings = (s: Settings) => {
    settings = s;
    backend.applySettings(s);
    fpsEl.style.display = s.showFps ? 'block' : 'none';
  };

  // ---------------- IPC (두 백엔드 공용)
  if (bridge) {
    bridge.on(ToStage.settings, (s: Settings) => applySettings(s));
    bridge.on(ToStage.utteranceBegin, (p: { utteranceId: string; total: number; text: string }) => backend.begin(p.utteranceId, p.total, p.text ?? ''));
    bridge.on(ToStage.chunk, (c: SpeechChunk) => backend.addChunk(c));
    bridge.on(ToStage.clip, (r: ClipRequest) => backend.playClip(r));
    bridge.on(ToStage.stop, () => backend.stop());
    bridge.on(ToStage.pause, () => backend.pause());
    bridge.on(ToStage.resume, () => backend.resume());
    bridge.on(ToStage.emotion, (e: Emotion) => {
      if ((EMOTIONS as readonly string[]).includes(e)) backend.setEmotion(e);
    });
    bridge.on(ToStage.gesture, (g: GestureId) => {
      if ((GESTURES as readonly string[]).includes(g)) backend.playGesture(g);
    });
    bridge.on(ToStage.reloadCharacter, () => void backend.reload());
    bridge.on(ToStage.videoSession, (a: 'connect' | 'disconnect') => backend.videoSession(a));
    bridge.on(ToStage.idleClip, (c: ClipSource | null) => backend.setIdleClip(c));
    bridge.on(ToStage.preloadClip, (c: ClipSource | null) => backend.preloadClip(c));
  }

  // ---------------- 렌더 루프
  let last = performance.now();
  let frames = 0;
  let fpsT = last;
  let lastPreview = 0;
  const preview = document.createElement('canvas');
  preview.width = 240;

  const frame = (): void => {
    requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    backend.frame(dt);
    frames++;
    if (now - fpsT > 500) {
      if (settings.showFps) fpsEl.textContent = `${Math.round((frames * 1000) / (now - fpsT))} fps`;
      frames = 0;
      fpsT = now;
    }
    // 컨트롤 패널 미리보기 (1초마다, 렌더 직후 같은 프레임에서 복사)
    if (bridge && now - lastPreview > 1000) {
      lastPreview = now;
      preview.height = Math.round((240 * canvas.height) / Math.max(1, canvas.width));
      const ctx = preview.getContext('2d')!;
      ctx.clearRect(0, 0, preview.width, preview.height);
      ctx.drawImage(canvas, 0, 0, preview.width, preview.height);
      bridge.send(FromStage.preview, preview.toDataURL('image/webp', 0.7));
    }
  };

  window.addEventListener('resize', () => backend.resize());
  backend.resize();
  await backend.init(settings);
  applySettings(settings);
  (window as unknown as { __mcBackend: AvatarBackend }).__mcBackend = backend;
  bridge?.send(FromStage.ready);
  requestAnimationFrame(frame);
}

void start();
