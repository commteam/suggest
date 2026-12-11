// 3D 캐릭터 백엔드 (기존 Three.js 사회자)

import * as THREE from 'three';
import { FromStage } from '@shared/ipc';
import type { CharacterInfo, ClipRequest, Emotion, GestureId, Settings, SpeechChunk } from '@shared/types';
import { StageScene } from '../scene';
import { loadCharacterConfig, type CharacterConfig } from '../config';
import { loadCharacter } from '../character/loader';
import { createBadge, type BadgeHandle } from '../character/badge';
import { Animator } from '../animation/animator';
import { SpeechPlayer } from '../audio/player';
import type { AvatarBackend, SendStageEvent } from './types';

export class ThreeBackend implements AvatarBackend {
  readonly id = '3d' as const;
  private stage: StageScene;
  private settings: Settings | null = null;
  private animator: Animator | null = null;
  private badge: BadgeHandle | null = null;
  private character: THREE.Object3D | null = null;
  private config: CharacterConfig | null = null;
  private backToNeutral = 0;
  private info: CharacterInfo | null = null;
  readonly player: SpeechPlayer;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private send: SendStageEvent,
  ) {
    this.stage = new StageScene(canvas);
    const a = () => this.animator;
    this.player = new SpeechPlayer({
      utteranceStart: (id) => {
        a()?.setSpeaking(true);
        send({ type: 'utteranceStart', utteranceId: id });
      },
      chunkStart: (c) => {
        this.backToNeutral = 0;
        a()?.setSpeaking(true);
        a()?.setEmotion(c.emotion);
        if (c.audio) a()?.lipsync.start(c.lipsync, c.visemes);
        send({ type: 'chunkStart', utteranceId: c.utteranceId, index: c.index, total: c.total, text: c.text });
      },
      chunkEnd: (c, pauseMs) => {
        a()?.lipsync.stop();
        a()?.expression.sentenceEndSmile();
        if (c.index + 1 < c.total) a()?.idle.inhale(pauseMs > 400 ? 0.7 : 0.45);
        send({ type: 'chunkEnd', utteranceId: c.utteranceId, index: c.index });
      },
      utteranceEnd: (id, stopped) => {
        a()?.lipsync.stop();
        if (stopped) a()?.gestures.release();
        if (!this.player.busy) {
          a()?.setSpeaking(false);
          this.backToNeutral = performance.now() + 2500;
        }
        send({ type: 'utteranceEnd', utteranceId: id, stopped });
      },
      progress: (id, index, total, frac) => send({ type: 'progress', utteranceId: id, index, total, chunkProgress: frac }),
      waiting: (id, index) => send({ type: 'waiting', utteranceId: id, index }),
      gesture: (c, i) => {
        const g = c.gestures[i];
        if (g) a()?.playGesture(g.gesture, g.side);
      },
      emphasis: () => {
        a()?.expression.emphasis(0.9);
        if (!a()?.gestures.busy) a()?.accent(0.6);
      },
      error: (message) => send({ type: 'error', message }),
    });
  }

  async init(s: Settings): Promise<void> {
    this.applySettings(s);
    await this.reload();
  }

  async reload(): Promise<void> {
    this.config = await loadCharacterConfig();
    const loaded = await loadCharacter(this.config);
    if (this.character) {
      this.stage.placement.remove(this.character);
      this.badge?.dispose();
    }
    this.character = loaded.root;
    this.stage.placement.add(this.character);
    this.stage.setCharacterHeight(this.config.transform.autoHeight);
    this.animator = new Animator(loaded.rig, this.config);
    await this.animator.loadClips(this.config);
    this.badge = await createBadge(loaded.rig, this.config.badge, this.stage.renderer.capabilities.getMaxAnisotropy());
    if (this.settings) this.badge.apply(this.settings.badge, this.settings.character.mirror);
    const info: CharacterInfo = { ...loaded.info, badge: this.badge.kind };
    if (this.badge.kind === 'placeholder') info.warnings.push(`CI 파일(${this.config.badge.image})이 없어 자리표시 배지를 표시합니다.`);
    this.info = info;
    window.mc?.send(FromStage.characterInfo, info);
    (window as unknown as { __mcStage: unknown }).__mcStage = { backend: '3d', animator: this.animator, rig: loaded.rig, player: this.player, stage: this.stage, info };
  }

  applySettings(s: Settings): void {
    this.settings = s;
    this.stage.applySettings(s);
    this.badge?.apply(s.badge, s.character.mirror);
    this.player.setVolume(s.tts.volume / 100);
    void this.player.setOutputDevice(s.audioOutputDeviceId);
  }

  begin(id: string, total: number): void {
    this.player.begin(id, total);
  }
  addChunk(c: SpeechChunk): void {
    this.player.addChunk(c);
  }
  playClip(req: ClipRequest): void {
    // 3D 모드에서는 영상 큐가 오지 않지만, 혹시 오면 끝난 것으로 처리
    this.send({ type: 'error', message: '3D 모드에서는 AI 휴먼 영상을 재생할 수 없습니다.' });
    this.send({ type: 'utteranceEnd', utteranceId: req.utteranceId, stopped: true });
  }
  stop(): void {
    this.player.stop();
  }
  pause(): void {
    this.player.pause();
    this.send({ type: 'paused' });
  }
  resume(): void {
    this.player.resume();
    this.send({ type: 'resumed' });
  }
  setEmotion(e: Emotion): void {
    this.animator?.setEmotion(e);
    this.backToNeutral = 0;
  }
  playGesture(g: GestureId): void {
    this.animator?.playGesture(g, Math.random() < 0.5 ? 'left' : 'right');
  }
  videoSession(): void {
    /* 3D 에는 세션 없음 */
  }
  setIdleClip(): void {
    /* 없음 */
  }
  preloadClip(): void {
    /* 없음 */
  }

  frame(dt: number): void {
    this.player.tick();
    const an = this.animator;
    if (an) {
      if (this.backToNeutral && performance.now() > this.backToNeutral) {
        an.setEmotion('neutral');
        this.backToNeutral = 0;
      }
      const lv = this.player.levels();
      an.update(dt, { ms: this.player.positionMs, rms: lv.rms, hiRatio: lv.hiRatio, paused: this.player.paused });
    }
    this.stage.render();
  }

  resize(): void {
    this.stage.resize();
  }

  debug(): Record<string, unknown> {
    return { backend: '3d', info: this.info };
  }
}
