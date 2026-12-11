// A 모니터: 사회자 창. 3D 씬 + 캐릭터 + 애니메이션 + 음성 재생

import * as THREE from 'three';
import '@shared/bridge';
import { FromStage, ToStage, type StageEvent } from '@shared/ipc';
import { DEFAULT_SETTINGS } from '@shared/defaults';
import { EMOTIONS, GESTURES, type CharacterInfo, type Emotion, type GestureId, type Settings, type SpeechChunk } from '@shared/types';
import { StageScene } from './scene';
import { loadCharacterConfig, type CharacterConfig } from './config';
import { loadCharacter } from './character/loader';
import { createBadge, type BadgeHandle } from './character/badge';
import { Animator } from './animation/animator';
import { SpeechPlayer } from './audio/player';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const fpsEl = document.getElementById('fps') as HTMLDivElement;
const bridge = window.mc;
const send = (ev: StageEvent) => bridge?.send(FromStage.event, ev);

const stage = new StageScene(canvas);
let settings: Settings = DEFAULT_SETTINGS;
let animator: Animator | null = null;
let badge: BadgeHandle | null = null;
let character: THREE.Object3D | null = null;
let config: CharacterConfig | null = null;
let backToNeutral = 0;

const player = new SpeechPlayer({
  utteranceStart: (id) => {
    animator?.setSpeaking(true);
    send({ type: 'utteranceStart', utteranceId: id });
  },
  chunkStart: (c) => {
    backToNeutral = 0;
    animator?.setSpeaking(true);
    animator?.setEmotion(c.emotion);
    if (c.audio) animator?.lipsync.start(c.lipsync, c.visemes);
    send({ type: 'chunkStart', utteranceId: c.utteranceId, index: c.index, total: c.total, text: c.text });
  },
  chunkEnd: (c, pauseMs) => {
    animator?.lipsync.stop();
    animator?.expression.sentenceEndSmile();
    if (c.index + 1 < c.total) animator?.idle.inhale(pauseMs > 400 ? 0.7 : 0.45);
    send({ type: 'chunkEnd', utteranceId: c.utteranceId, index: c.index });
  },
  utteranceEnd: (id, stopped) => {
    animator?.lipsync.stop();
    if (stopped) animator?.gestures.release();
    if (!player.busy) {
      animator?.setSpeaking(false);
      backToNeutral = performance.now() + 2500;
    }
    send({ type: 'utteranceEnd', utteranceId: id, stopped });
  },
  progress: (id, index, total, frac) => send({ type: 'progress', utteranceId: id, index, total, chunkProgress: frac }),
  waiting: (id, index) => send({ type: 'waiting', utteranceId: id, index }),
  gesture: (c, i) => {
    const g = c.gestures[i];
    if (g) animator?.playGesture(g.gesture, g.side);
  },
  emphasis: () => {
    animator?.expression.emphasis(0.9);
    if (!animator?.gestures.busy) animator?.accent(0.6);
  },
  error: (message) => send({ type: 'error', message }),
});

async function loadAll(): Promise<void> {
  config = await loadCharacterConfig();
  const loaded = await loadCharacter(config);
  if (character) {
    stage.placement.remove(character);
    badge?.dispose();
  }
  character = loaded.root;
  stage.placement.add(character);
  stage.setCharacterHeight(config.transform.autoHeight);
  animator = new Animator(loaded.rig, config);
  await animator.loadClips(config);
  badge = await createBadge(loaded.rig, config.badge, stage.renderer.capabilities.getMaxAnisotropy());
  badge.apply(settings.badge, settings.character.mirror);
  const info: CharacterInfo = { ...loaded.info, badge: badge.kind };
  if (badge.kind === 'placeholder') info.warnings.push(`CI 파일(${config.badge.image})이 없어 자리표시 배지를 표시합니다.`);
  bridge?.send(FromStage.characterInfo, info);
  (window as unknown as { __mcStage: unknown }).__mcStage = { animator, rig: loaded.rig, player, stage, info };
}

function applySettings(s: Settings): void {
  settings = s;
  stage.applySettings(s);
  badge?.apply(s.badge, s.character.mirror);
  player.setVolume(s.tts.volume / 100);
  void player.setOutputDevice(s.audioOutputDeviceId);
  fpsEl.style.display = s.showFps ? 'block' : 'none';
}

// ---------------- IPC
if (bridge) {
  bridge.on(ToStage.settings, (s: Settings) => applySettings(s));
  bridge.on(ToStage.utteranceBegin, (p: { utteranceId: string; total: number }) => player.begin(p.utteranceId, p.total));
  bridge.on(ToStage.chunk, (c: SpeechChunk) => player.addChunk(c));
  bridge.on(ToStage.stop, () => player.stop());
  bridge.on(ToStage.pause, () => {
    player.pause();
    send({ type: 'paused' });
  });
  bridge.on(ToStage.resume, () => {
    player.resume();
    send({ type: 'resumed' });
  });
  bridge.on(ToStage.emotion, (e: Emotion) => {
    if ((EMOTIONS as readonly string[]).includes(e)) {
      animator?.setEmotion(e);
      backToNeutral = 0;
    }
  });
  bridge.on(ToStage.gesture, (g: GestureId) => {
    if ((GESTURES as readonly string[]).includes(g)) animator?.playGesture(g, Math.random() < 0.5 ? 'left' : 'right');
  });
  bridge.on(ToStage.reloadCharacter, () => void loadAll());
}

// ---------------- 렌더 루프
const clock = new THREE.Clock();
let frames = 0;
let fpsT = performance.now();
let lastPreview = 0;
const preview = document.createElement('canvas');
preview.width = 240;

function frame(): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, clock.getDelta());
  player.tick();
  if (animator) {
    if (backToNeutral && performance.now() > backToNeutral) {
      animator.setEmotion('neutral');
      backToNeutral = 0;
    }
    const lv = player.levels();
    animator.update(dt, { ms: player.positionMs, rms: lv.rms, hiRatio: lv.hiRatio, paused: player.paused });
  }
  stage.render();

  const now = performance.now();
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
}

window.addEventListener('resize', () => stage.resize());
stage.resize();
applySettings(settings);
void loadAll().then(() => {
  bridge?.send(FromStage.ready);
  requestAnimationFrame(frame);
});
