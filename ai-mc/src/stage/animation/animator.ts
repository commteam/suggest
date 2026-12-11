// 애니메이션 레이어 합성기
// 1) 기본 자세(대기 변형 크로스페이드) → 2) 제스처(상체 마스크) → 3) 대기 덧셈(호흡·흔들림·체중 이동·시선)
// → 4) 다리 IK → 5) 블렌드셰이프(표정 + 립싱크 + 깜빡임)

import * as THREE from 'three';
import type { Emotion, GestureId } from '@shared/types';
import type { Rig, BoneKey } from '../character/rig';
import type { CharacterConfig } from '../config';
import { PoseCompiler, eulerDeg, type CompiledPose } from './poseCompiler';
import { basePoses } from './poses';
import { IdleLayer } from './idle';
import { LipsyncLayer, DEFAULT_ARKIT_VISEMES, OCULUS_VISEMES, type MorphWeights } from './lipsync';
import { ExpressionLayer } from './expression';
import { GesturePlayer } from './gesture';
import { LegIK } from './legIK';
import { Smooth, rand, smootherstep } from './noise';

export interface SpeechFrame {
  /** 재생 중인 오디오 위치(ms), 말하지 않으면 -1 */
  ms: number;
  rms: number;
  hiRatio: number;
  paused: boolean;
}

export class Animator {
  readonly compiler: PoseCompiler;
  readonly idle = new IdleLayer();
  readonly lipsync = new LipsyncLayer();
  readonly expression = new ExpressionLayer();
  readonly gestures: GesturePlayer;
  private ik: LegIK;
  private bases: Record<string, CompiledPose> = {};
  private baseNames: string[] = [];
  private baseFrom = 'clasp';
  private baseTo = 'clasp';
  private baseBlend = 1;
  private nextBaseChange = rand(12, 22);
  private baseCurrent: CompiledPose = new Map();
  private t = 0;
  private nod = new Smooth(0);
  private nodTarget = 0;
  private nodUntil = 0;
  private eyesBones: boolean;
  private eyesMorphs: boolean;
  private maxYaw: number;
  private maxPitch: number;
  private visemeTarget: 'arkit' | 'oculus';
  private idleClipIds: string[] = [];
  private nextIdleClip = rand(25, 45);

  constructor(
    private rig: Rig,
    cfg: CharacterConfig,
  ) {
    this.compiler = new PoseCompiler(rig);
    this.gestures = new GesturePlayer(rig, this.compiler);
    this.ik = new LegIK(rig);
    this.eyesBones = cfg.eyes.useBones;
    this.eyesMorphs = cfg.eyes.useMorphs;
    this.maxYaw = cfg.eyes.maxYaw;
    this.maxPitch = cfg.eyes.maxPitch;
    this.visemeTarget = cfg.visemeTarget === 'auto' ? (rig.hasMorph('viseme_aa') ? 'oculus' : 'arkit') : cfg.visemeTarget;
    const vmap: Record<number, MorphWeights> = { ...(this.visemeTarget === 'oculus' ? OCULUS_VISEMES : DEFAULT_ARKIT_VISEMES) };
    for (const [k, w] of Object.entries(cfg.visemeMap ?? {})) vmap[Number(k)] = w;
    this.lipsync.setMapping(vmap);
    if (cfg.emotions) this.expression.setPresets(cfg.emotions);

    const poses = basePoses(cfg.pose);
    for (const [name, spec] of Object.entries(poses)) this.bases[name] = this.compiler.compile(spec);
    this.baseNames = Object.keys(this.bases);
    // 발 고정점은 기본 자세에서 잡는다
    rig.resetPose();
    this.ik.capture();
  }

  async loadClips(cfg: CharacterConfig): Promise<void> {
    await this.gestures.loadClips(cfg.clips.gestures);
    const idleMap = Object.fromEntries(cfg.clips.idle.map((f, i) => [`idle_clip_${i}`, f]));
    this.idleClipIds = await this.gestures.loadClips(idleMap);
  }

  playGesture(id: GestureId | string, side?: 'left' | 'right'): void {
    this.gestures.play(id, side);
  }

  setEmotion(e: Emotion): void {
    this.expression.setEmotion(e);
  }

  /** 강조 끄덕임 */
  accent(strength = 1): void {
    this.nodTarget = 2.2 * strength;
    this.nodUntil = this.t + 0.18;
  }

  setSpeaking(on: boolean): void {
    this.idle.speaking = on;
    this.expression.speaking = on;
  }

  private baseQ = (k: BoneKey): THREE.Quaternion => this.baseCurrent.get(k) ?? this.rig.restLocalQ.get(k)!;

  update(dt: number, speech: SpeechFrame): void {
    this.t += dt;
    const r = this.rig;
    r.resetPose();

    // ---- 1. 기본 자세 (대기 변형을 가끔 바꿔 크로스페이드)
    if (this.t >= this.nextBaseChange && !this.gestures.busy) {
      this.baseFrom = this.baseTo;
      const choices = this.baseNames.filter((n) => n !== this.baseFrom);
      this.baseTo = choices[Math.floor(Math.random() * choices.length)];
      this.baseBlend = 0;
      this.nextBaseChange = this.t + rand(12, 25);
    }
    this.baseBlend = Math.min(1, this.baseBlend + dt / 1.8);
    const s = smootherstep(this.baseBlend);
    const from = this.bases[this.baseFrom];
    const to = this.bases[this.baseTo];
    for (const k of new Set([...from.keys(), ...to.keys()])) {
      const rest = r.restLocalQ.get(k)!;
      const q = this.baseCurrent.get(k) ?? new THREE.Quaternion();
      q.slerpQuaternions(from.get(k) ?? rest, to.get(k) ?? rest, s);
      this.baseCurrent.set(k, q);
    }
    for (const [k, q] of this.baseCurrent) r.get(k)?.quaternion.copy(q);

    // 가끔 외부 대기 클립 (설정된 경우)
    if (this.idleClipIds.length && this.t >= this.nextIdleClip && speech.ms < 0 && !this.gestures.busy) {
      this.gestures.play(this.idleClipIds[Math.floor(Math.random() * this.idleClipIds.length)]);
      this.nextIdleClip = this.t + rand(25, 50);
    }

    // ---- 2. 제스처
    const g = this.gestures.update(dt, this.baseQ);
    for (const [k, q] of g.pose) r.get(k)?.quaternion.copy(q);
    if (g.accents) this.accent(0.8);

    // ---- 3. 대기 덧셈 레이어
    const idle = this.idle.update(dt);
    if (this.t > this.nodUntil) this.nodTarget = 0;
    const nod = this.nod.update(this.nodTarget, 0.09, dt);
    for (const [k, rot] of Object.entries(idle.rot)) {
      if (!r.has(k)) continue;
      const extra = k === 'head' ? nod : k === 'neck' ? nod * 0.4 : 0;
      r.applyCharRotation(k, eulerDeg([rot[0] + extra, rot[1], rot[2]]));
    }
    r.applyCharOffset('hips', _v.set(...idle.hipsOffset));
    // 손가락 미세 움직임
    for (const side of ['left', 'right'] as const) {
      const n = idle.fingerNoise[side];
      for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
        const k = `${side}${f}1`;
        const b = r.get(k);
        const axis = this.fingerAxis(k);
        if (b && axis) b.quaternion.multiply(_q.setFromAxisAngle(axis, n * (f === 'Index' ? 1.3 : 1)));
      }
    }
    // 시선 (눈 본)
    const yaw = THREE.MathUtils.clamp(idle.eyeYaw, -this.maxYaw, this.maxYaw);
    const pitch = THREE.MathUtils.clamp(idle.eyePitch, -this.maxPitch, this.maxPitch);
    if (this.eyesBones) for (const e of ['leftEye', 'rightEye']) if (r.has(e)) r.applyCharRotation(e, eulerDeg([pitch, yaw, 0]));

    // ---- 4. 다리 IK
    r.root.updateMatrixWorld(true);
    this.ik.solve();

    // ---- 5. 블렌드셰이프
    const morphs: MorphWeights = {};
    const addW = (w: MorphWeights | null, k = 1) => {
      if (!w) return;
      for (const [n, v] of Object.entries(w)) morphs[n] = (morphs[n] ?? 0) + v * k;
    };
    addW(this.expression.update(dt));
    addW(g.expression, 0.6);
    addW(this.lipsync.update(dt, Math.max(0, speech.ms), speech.rms, speech.hiRatio, speech.paused));
    // 깜빡임 + 아래를 볼 때 눈꺼풀이 살짝 내려옴
    const lidDown = Math.max(0, pitch / this.maxPitch) * 0.18;
    morphs.eyeBlinkLeft = Math.max(morphs.eyeBlinkLeft ?? 0, idle.blink, lidDown + (morphs.eyeSquintLeft ?? 0) * 0.3);
    morphs.eyeBlinkRight = Math.max(morphs.eyeBlinkRight ?? 0, idle.blink, lidDown + (morphs.eyeSquintRight ?? 0) * 0.3);
    if (idle.blink > 0.2) {
      morphs.eyeWideLeft = 0;
      morphs.eyeWideRight = 0;
    }
    if (this.eyesMorphs) {
      const y = yaw / this.maxYaw;
      const p = pitch / this.maxPitch;
      // +yaw = 캐릭터 왼쪽: 왼눈은 바깥, 오른눈은 안쪽
      morphs.eyeLookOutLeft = Math.max(0, y) * 0.8;
      morphs.eyeLookInRight = Math.max(0, y) * 0.8;
      morphs.eyeLookInLeft = Math.max(0, -y) * 0.8;
      morphs.eyeLookOutRight = Math.max(0, -y) * 0.8;
      morphs.eyeLookDownLeft = morphs.eyeLookDownRight = Math.max(0, p) * 0.7;
      morphs.eyeLookUpLeft = morphs.eyeLookUpRight = Math.max(0, -p) * 0.7;
    }
    r.clearMorphs();
    for (const [n, w] of Object.entries(morphs)) r.setMorph(n, w);
  }

  private axisCache = new Map<string, THREE.Vector3 | null>();
  private fingerAxis(k: string): THREE.Vector3 | null {
    if (!this.axisCache.has(k)) {
      // fingerCurl 로 1도 굽힌 회전에서 축을 역산
      const rest = this.rig.restLocalQ.get(k);
      const q = rest ? this.compiler.fingerCurl(k, 1, new THREE.Quaternion()) : null;
      let axis: THREE.Vector3 | null = null;
      if (q && rest) {
        const d = rest.clone().invert().multiply(q);
        const s = Math.sqrt(1 - d.w * d.w);
        if (s > 1e-6) axis = new THREE.Vector3(d.x / s, d.y / s, d.z / s);
      }
      this.axisCache.set(k, axis);
    }
    return this.axisCache.get(k)!;
  }
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
