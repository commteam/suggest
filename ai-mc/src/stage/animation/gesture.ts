// 제스처 레이어 (상체 마스크). 절차적 키프레임 제스처 또는 외부 애니메이션 클립(Mixamo 등)을 재생한다.
// 새 제스처가 들어오면 현재 자세에서 이어서 시작하고, 끝나면 기본 자세로 부드럽게 돌아온다.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { GestureId } from '@shared/types';
import { Rig, type BoneKey } from '../character/rig';
import type { CompiledPose, PoseCompiler } from './poseCompiler';
import { GESTURE_DEFS, sidedKeys, type GestureDef } from './poses';
import { rand, smootherstep } from './noise';
import { assetUrl } from '../config';
import type { MorphWeights } from './lipsync';

/** 제스처가 건드릴 수 있는 본 (하체 제외) */
const UPPER = /^(spine|chest|upperChest|neck|head|left|right)/;
const isUpper = (k: string) => UPPER.test(k) && !/(UpperLeg|LowerLeg|Foot|Toes|Eye)$/.test(k);

interface Source {
  duration: number;
  bones: Set<BoneKey>;
  accents: number[];
  expression?: MorphWeights;
  sample(t: number, base: (k: BoneKey) => THREE.Quaternion, out: CompiledPose): void;
}

class KeyframeSource implements Source {
  bones = new Set<BoneKey>();
  duration: number;
  constructor(
    private keys: { t: number; pose: CompiledPose | null }[],
    public accents: number[],
    private amp = 1,
    public expression?: MorphWeights,
  ) {
    for (const k of keys) if (k.pose) for (const b of k.pose.keys()) this.bones.add(b);
    this.duration = keys[keys.length - 1].t;
  }

  sample(t: number, base: (k: BoneKey) => THREE.Quaternion, out: CompiledPose): void {
    const ks = this.keys;
    let i = 0;
    while (i + 1 < ks.length - 1 && ks[i + 1].t <= t) i++;
    const a = ks[i];
    const b = ks[Math.min(i + 1, ks.length - 1)];
    const s = b.t > a.t ? smootherstep((t - a.t) / (b.t - a.t)) : 1;
    for (const bone of this.bones) {
      const bq = base(bone);
      const qa = _qa.copy(a.pose?.get(bone) ?? bq);
      const qb = _qb.copy(b.pose?.get(bone) ?? bq);
      if (this.amp !== 1) {
        if (a.pose?.has(bone)) qa.slerpQuaternions(bq, qa.clone(), this.amp);
        if (b.pose?.has(bone)) qb.slerpQuaternions(bq, qb.clone(), this.amp);
      }
      out.set(bone, (out.get(bone) ?? new THREE.Quaternion()).slerpQuaternions(qa, qb, s));
    }
  }
}

/** 외부 클립: 소스/대상 휴지 자세 차이를 캐릭터 공간 델타로 보정해 리타깃 */
class ClipSource implements Source {
  bones = new Set<BoneKey>();
  accents: number[] = [];
  duration: number;
  private tracks = new Map<BoneKey, THREE.Interpolant>();
  private order: BoneKey[] = [];
  private fade = 0.35;

  constructor(
    private src: Rig,
    private dst: Rig,
    clip: THREE.AnimationClip,
  ) {
    this.duration = clip.duration;
    const nodeToKey = new Map<string, BoneKey>();
    for (const [k, node] of src.bones) nodeToKey.set(node.name, k);
    for (const tr of clip.tracks) {
      const m = tr.name.match(/^(.*)\.quaternion$/);
      if (!m) continue;
      const k = nodeToKey.get(m[1]) ?? nodeToKey.get(THREE.PropertyBinding.sanitizeNodeName(m[1]));
      if (!k || !isUpper(k) || !dst.has(k)) continue;
      this.tracks.set(k, new THREE.QuaternionLinearInterpolant(tr.times, tr.values, 4, new Float32Array(4)));
      this.bones.add(k);
    }
    // 부모 → 자식 순서
    const depth = (k: BoneKey) => {
      let d = 0;
      let p = dst.parentKey.get(k);
      while (p) ((d += 1), (p = dst.parentKey.get(p)));
      return d;
    };
    this.order = [...this.bones].sort((a, b) => depth(a) - depth(b));
  }

  sample(t: number, base: (k: BoneKey) => THREE.Quaternion, out: CompiledPose): void {
    const w = Math.min(1, t / this.fade, (this.duration - t) / this.fade);
    const srcWorld = new Map<BoneKey, THREE.Quaternion>();
    const dstWorld = new Map<BoneKey, THREE.Quaternion>();
    const worldOf = (rig: Rig, map: Map<BoneKey, THREE.Quaternion>, k: BoneKey, local: THREE.Quaternion) => {
      const pk = rig.parentKey.get(k);
      const parent = pk && map.has(pk) ? map.get(pk)!.clone().multiply(rig.restQ.get(pk)!.clone().invert()).multiply(rig.parentRestQ.get(k)!) : rig.parentRestQ.get(k)!.clone();
      return { parent, world: parent.clone().multiply(local) };
    };
    const tt = Math.max(0, Math.min(this.duration, t));
    for (const k of this.order) {
      const v = this.tracks.get(k)!.evaluate(tt) as unknown as number[];
      const local = new THREE.Quaternion(v[0], v[1], v[2], v[3]).normalize();
      const s = worldOf(this.src, srcWorld, k, local);
      srcWorld.set(k, s.world);
      const delta = s.world.clone().multiply(this.src.restQ.get(k)!.clone().invert());
      const targetWorld = delta.multiply(this.dst.restQ.get(k)!);
      const pk = this.dst.parentKey.get(k);
      const dParent = pk && dstWorld.has(pk)
        ? dstWorld.get(pk)!.clone().multiply(this.dst.restQ.get(pk)!.clone().invert()).multiply(this.dst.parentRestQ.get(k)!)
        : this.dst.parentRestQ.get(k)!.clone();
      dstWorld.set(k, targetWorld.clone());
      const q = dParent.invert().multiply(targetWorld);
      out.set(k, (out.get(k) ?? new THREE.Quaternion()).slerpQuaternions(base(k), q, Math.max(0, w)));
    }
  }
}

interface Active {
  id: string;
  src: Source;
  t: number;
  timeScale: number;
  firedAccents: number;
}

export class GesturePlayer {
  private active: Active | null = null;
  private last: CompiledPose = new Map();
  private clips = new Map<string, () => Source>();
  private compiledCache = new Map<string, { t: number; pose: CompiledPose | null }[]>();

  constructor(
    private rig: Rig,
    private compiler: PoseCompiler,
  ) {}

  /** character.config.json 의 clips.gestures 로딩 */
  async loadClips(map: Record<string, string>): Promise<string[]> {
    const loaded: string[] = [];
    for (const [id, file] of Object.entries(map)) {
      try {
        const { scene, clip } = await loadClipFile(file);
        const srcRig = new Rig(scene, {}, {});
        this.clips.set(id, () => new ClipSource(srcRig, this.rig, clip));
        loaded.push(id);
      } catch (err) {
        console.warn(`[gesture] clip ${id} (${file}) 로딩 실패`, err);
      }
    }
    return loaded;
  }

  get busy(): boolean {
    return !!this.active && this.active.t < this.active.src.duration - 0.45;
  }

  get currentId(): string | null {
    return this.active?.id ?? null;
  }

  play(id: GestureId | string, side?: 'left' | 'right'): void {
    const clipFactory = this.clips.get(id);
    let src: Source;
    if (clipFactory) src = clipFactory();
    else {
      const def = GESTURE_DEFS[id as GestureId];
      if (!def) return;
      src = this.keyframeSource(def, side);
    }
    // 진행 중인 제스처가 있으면 현재 자세에서 이어 붙인다
    if (this.active && this.last.size && src instanceof KeyframeSource) {
      src = this.withStart(src, def(id), side);
    }
    this.active = { id, src, t: 0, timeScale: rand(0.93, 1.07), firedAccents: 0 };
  }

  /** 즉시 기본 자세로 0.45초 동안 돌아가기 */
  release(): void {
    if (!this.active || !this.last.size) {
      this.active = null;
      return;
    }
    const snap: CompiledPose = new Map([...this.last].map(([k, q]) => [k, q.clone()]));
    this.active = { id: 'release', src: new KeyframeSource([{ t: 0, pose: snap }, { t: 0.45, pose: null }], []), t: 0, timeScale: 1, firedAccents: 0 };
  }

  private keyframeSource(def: GestureDef, side?: 'left' | 'right'): KeyframeSource {
    const cacheKey = `${def.id}|${side ?? ''}`;
    let keys = this.compiledCache.get(cacheKey);
    if (!keys) {
      keys = sidedKeys(def, side).map((k) => ({ t: k.t, pose: k.pose ? this.compiler.compile(k.pose) : null }));
      this.compiledCache.set(cacheKey, keys);
    }
    return new KeyframeSource(keys, def.accentAt ?? [], rand(0.85, 1), def.expression);
  }

  private withStart(src: KeyframeSource, d: GestureDef | undefined, side?: 'left' | 'right'): Source {
    if (!d) return src;
    const keys = this.compiledCache.get(`${d.id}|${side ?? ''}`)!;
    const snap: CompiledPose = new Map([...this.last].map(([k, q]) => [k, q.clone()]));
    const merged = keys.map((k, i) => (i === 0 ? { t: 0, pose: snap } : k));
    return new KeyframeSource(merged, d.accentAt ?? [], 1, d.expression);
  }

  clearCache(): void {
    this.compiledCache.clear();
  }

  /**
   * @returns 제스처가 덮어쓸 본 자세, 이번 프레임에 발생한 강조 수, 표정 가중치
   */
  update(dt: number, base: (k: BoneKey) => THREE.Quaternion): { pose: CompiledPose; accents: number; expression: MorphWeights | null } {
    const out: CompiledPose = new Map();
    if (!this.active) {
      this.last = out;
      return { pose: out, accents: 0, expression: null };
    }
    const a = this.active;
    a.t += dt * a.timeScale;
    let accents = 0;
    while (a.firedAccents < a.src.accents.length && a.t >= a.src.accents[a.firedAccents]) {
      a.firedAccents++;
      accents++;
    }
    a.src.sample(Math.min(a.t, a.src.duration), base, out);
    let expression: MorphWeights | null = null;
    if (a.src.expression) {
      const env = Math.min(1, a.t / 0.4, Math.max(0, (a.src.duration - a.t) / 0.5));
      expression = Object.fromEntries(Object.entries(a.src.expression).map(([k, v]) => [k, v * env]));
    }
    if (a.t >= a.src.duration) this.active = null;
    this.last = out;
    return { pose: out, accents, expression };
  }
}

function def(id: string): GestureDef | undefined {
  return GESTURE_DEFS[id as GestureId];
}

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

async function loadClipFile(rel: string): Promise<{ scene: THREE.Object3D; clip: THREE.AnimationClip }> {
  const url = assetUrl(rel);
  if (rel.toLowerCase().endsWith('.fbx')) {
    const obj = await new FBXLoader().loadAsync(url);
    if (!obj.animations[0]) throw new Error('애니메이션 없음');
    return { scene: obj, clip: obj.animations[0] };
  }
  const gltf = await new GLTFLoader().loadAsync(url);
  if (!gltf.animations[0]) throw new Error('애니메이션 없음');
  return { scene: gltf.scene, clip: gltf.animations[0] };
}
