// 자세 정의(PoseSpec) → 본별 로컬 쿼터니언.
// 팔·손은 "캐릭터 공간에서 가리킬 방향"으로, 척추·목·머리는 "캐릭터 공간 회전(도)"으로 정의한다.
// 방향 기반이라 T-포즈/A-포즈, 본 축 규약이 다른 모델(CC4, Mixamo, VRM)에서도 같은 모양이 나온다.

import * as THREE from 'three';
import { FINGERS, type BoneKey, type Rig, type Side } from '../character/rig';

export type V3 = [number, number, number];

export interface BoneSpec {
  /** 캐릭터 공간 방향 (정규화 안 해도 됨). 가슴이 곧게 서 있다고 가정한 방향 */
  dir?: V3;
  /** 방향 축 기준 비틀기 (도) */
  twist?: number;
  /** 캐릭터 공간 회전 (도, XYZ) — 척추/목/머리용 */
  rot?: V3;
}

export interface HandSpec {
  /** 0 = 편 손, 1 = 주먹 */
  curl?: number;
  thumb?: number;
}

export interface PoseSpec {
  bones?: Record<BoneKey, BoneSpec>;
  leftHand?: HandSpec;
  rightHand?: HandSpec;
}

export type CompiledPose = Map<BoneKey, THREE.Quaternion>;

const ARM_CHAIN = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand'] as const;
const SPINE_CHAIN = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'];
const FINGER_MAX: Record<string, [number, number, number]> = {
  Thumb: [25, 35, 35],
  Index: [70, 95, 65],
  Middle: [72, 98, 65],
  Ring: [74, 98, 62],
  Little: [76, 95, 60],
};

/** 좌우 대칭 복사: 왼쪽 정의로 오른쪽 만들기 */
export function mirrorSpec(spec: BoneSpec): BoneSpec {
  return {
    dir: spec.dir ? [-spec.dir[0], spec.dir[1], spec.dir[2]] : undefined,
    twist: spec.twist !== undefined ? -spec.twist : undefined,
    rot: spec.rot ? [spec.rot[0], -spec.rot[1], -spec.rot[2]] : undefined,
  };
}

export function mirrorPose(p: PoseSpec): PoseSpec {
  const bones: Record<string, BoneSpec> = {};
  for (const [k, v] of Object.entries(p.bones ?? {})) {
    const mk = k.startsWith('left') ? 'right' + k.slice(4) : k.startsWith('right') ? 'left' + k.slice(5) : k;
    bones[mk] = mirrorSpec(v);
  }
  return { bones, leftHand: p.rightHand, rightHand: p.leftHand };
}

/** 양쪽에 같은(대칭) 팔 정의를 적용 */
export function symmetric(left: Record<string, BoneSpec>): Record<string, BoneSpec> {
  const out: Record<string, BoneSpec> = {};
  for (const [k, v] of Object.entries(left)) {
    out['left' + k] = v;
    out['right' + k] = mirrorSpec(v);
  }
  return out;
}

export class PoseCompiler {
  /** 본 로컬 공간에서 "본이 가리키는 방향" 단위 벡터 */
  private localDir = new Map<BoneKey, THREE.Vector3>();
  /** 손가락 굽힘 축 (본 로컬) */
  private curlAxis = new Map<BoneKey, THREE.Vector3>();

  constructor(private rig: Rig) {
    for (const side of ['left', 'right'] as Side[]) {
      const chain = ARM_CHAIN.map((c) => side + c);
      const childOf: Record<string, string[]> = {
        [chain[0]]: [chain[1]],
        [chain[1]]: [chain[2]],
        [chain[2]]: [chain[3]],
        [chain[3]]: [`${side}Middle1`, `${side}Index1`, `${side}Ring1`],
      };
      for (const f of FINGERS) {
        childOf[`${side}${f}1`] = [`${side}${f}2`];
        childOf[`${side}${f}2`] = [`${side}${f}3`];
        childOf[`${side}${f}3`] = [];
      }
      for (const [b, kids] of Object.entries(childOf)) this.computeDir(b, kids);
      this.computeCurlAxes(side);
    }
    for (const side of ['left', 'right']) {
      this.computeDir(`${side}UpperLeg`, [`${side}LowerLeg`]);
      this.computeDir(`${side}LowerLeg`, [`${side}Foot`]);
    }
  }

  private computeDir(b: BoneKey, kids: string[]): void {
    const p = this.rig.restP.get(b);
    const q = this.rig.restQ.get(b);
    if (!p || !q) return;
    const kid = kids.find((k) => this.rig.restP.has(k));
    let dirChar: THREE.Vector3;
    if (kid) dirChar = this.rig.restP.get(kid)!.clone().sub(p);
    else {
      // 끝 본: 부모 방향을 이어받는다
      const pk = this.rig.parentKey.get(b);
      const pd = pk ? this.localDir.get(pk) : null;
      if (!pd || !pk) return;
      dirChar = pd.clone().applyQuaternion(this.rig.restQ.get(pk)!);
    }
    if (dirChar.lengthSq() < 1e-12) return;
    dirChar.normalize();
    this.localDir.set(b, dirChar.applyQuaternion(q.clone().invert()));
  }

  private computeCurlAxes(side: Side): void {
    const r = this.rig;
    const hand = `${side}Hand`;
    const idx = r.restP.get(`${side}Index1`);
    const lit = r.restP.get(`${side}Little1`) ?? r.restP.get(`${side}Ring1`);
    const mid = r.restP.get(`${side}Middle1`) ?? idx;
    const hp = r.restP.get(hand);
    if (!idx || !lit || !mid || !hp) return;
    const fwd = mid.clone().sub(hp).normalize();
    const across = idx.clone().sub(lit).normalize();
    // 손바닥 법선 (손바닥이 향하는 쪽)
    const palm = side === 'left' ? fwd.clone().cross(across) : across.clone().cross(fwd);
    palm.normalize();
    for (const f of FINGERS) {
      for (let i = 1; i <= 3; i++) {
        const b = `${side}${f}${i}`;
        const ld = this.localDir.get(b);
        const q = r.restQ.get(b);
        if (!ld || !q) continue;
        const d = ld.clone().applyQuaternion(q);
        let n = palm.clone();
        if (f === 'Thumb') n = palm.clone().add(across.clone().multiplyScalar(side === 'left' ? -0.6 : -0.6)).normalize();
        const axis = d.clone().cross(n).normalize();
        if (axis.lengthSq() < 1e-6) continue;
        this.curlAxis.set(b, axis.applyQuaternion(q.clone().invert()));
      }
    }
  }

  /** 손가락 굽힘을 로컬 회전으로 (휴지 로컬 회전에 오른쪽에서 곱함) */
  fingerCurl(b: BoneKey, amount: number, out: THREE.Quaternion): THREE.Quaternion | null {
    const axis = this.curlAxis.get(b);
    const rest = this.rig.restLocalQ.get(b);
    if (!axis || !rest) return null;
    const m = b.match(/(Thumb|Index|Middle|Ring|Little)(\d)$/);
    if (!m) return null;
    const deg = FINGER_MAX[m[1]][Number(m[2]) - 1] * amount;
    return out.copy(rest).multiply(_q.setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg)));
  }

  compile(spec: PoseSpec): CompiledPose {
    const r = this.rig;
    const out: CompiledPose = new Map();
    const bones = spec.bones ?? {};

    // 척추 계열: 휴지 부모 기준 캐릭터 공간 회전
    for (const k of SPINE_CHAIN) {
      const s = bones[k];
      if (!s?.rot || !r.has(k)) continue;
      const d = eulerDeg(s.rot);
      const pq = r.parentRestQ.get(k)!;
      const local = pq.clone().invert().multiply(d).multiply(pq).multiply(r.restLocalQ.get(k)!);
      out.set(k, local);
    }
    for (const k of ['leftEye', 'rightEye', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot']) {
      const s = bones[k];
      if (!s?.rot || !r.has(k)) continue;
      const pq = r.parentRestQ.get(k)!;
      out.set(k, pq.clone().invert().multiply(eulerDeg(s.rot)).multiply(pq).multiply(r.restLocalQ.get(k)!));
    }

    // 팔: 부모가 휴지(곧은 가슴)라고 보고 사슬을 따라 계산
    for (const side of ['left', 'right'] as Side[]) {
      let parentWorld: THREE.Quaternion | null = null;
      for (const c of ARM_CHAIN) {
        const k = side + c;
        if (!r.has(k)) continue;
        if (!parentWorld) parentWorld = r.parentRestQ.get(k)!.clone();
        const restLocal = r.restLocalQ.get(k)!;
        const cur: THREE.Quaternion = parentWorld.clone().multiply(restLocal);
        const s = bones[k];
        let world: THREE.Quaternion = cur;
        if (s) {
          if (s.dir) {
            const ld = this.localDir.get(k);
            if (ld) {
              const curDir = ld.clone().applyQuaternion(cur);
              const target = new THREE.Vector3(...s.dir).normalize();
              world = new THREE.Quaternion().setFromUnitVectors(curDir, target).multiply(cur);
              if (s.twist) world = new THREE.Quaternion().setFromAxisAngle(target, THREE.MathUtils.degToRad(s.twist)).multiply(world);
            }
          } else if (s.rot) world = eulerDeg(s.rot).multiply(cur);
          out.set(k, parentWorld.clone().invert().multiply(world));
        }
        parentWorld = world;
      }
      // 손가락
      const hs = side === 'left' ? spec.leftHand : spec.rightHand;
      if (hs) {
        for (const f of FINGERS) {
          const amt = f === 'Thumb' ? (hs.thumb ?? (hs.curl ?? 0) * 0.5) : (hs.curl ?? 0);
          for (let i = 1; i <= 3; i++) {
            const k = `${side}${f}${i}`;
            const q = this.fingerCurl(k, amt * (i === 1 ? 0.85 : 1), new THREE.Quaternion());
            if (q) out.set(k, q);
          }
        }
      }
    }
    return out;
  }

  getLocalDir(k: BoneKey): THREE.Vector3 | undefined {
    return this.localDir.get(k);
  }
}

const _q = new THREE.Quaternion();

export function eulerDeg(r: V3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(THREE.MathUtils.degToRad(r[0]), THREE.MathUtils.degToRad(r[1]), THREE.MathUtils.degToRad(r[2]), 'XYZ'),
  );
}
