// 2본 다리 IK: 골반이 흔들리거나 짝다리를 짚어도 발이 바닥에 고정되도록 한다.
// 좌우 반전(음수 스케일)에 영향받지 않도록 모든 계산을 캐릭터 공간에서 한다.

import * as THREE from 'three';
import type { Rig } from '../character/rig';

interface LegTargets {
  footPos: THREE.Vector3;
  footQ: THREE.Quaternion;
}

export class LegIK {
  private targets = new Map<'left' | 'right', LegTargets>();
  private invRoot = new THREE.Matrix4();
  enabled = true;

  constructor(private rig: Rig) {}

  private charPos(o: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    return out.setFromMatrixPosition(o.matrixWorld).applyMatrix4(this.invRoot);
  }

  private charQ(o: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
    out.copy(o.quaternion);
    let p = o.parent;
    while (p && p !== this.rig.root) {
      out.premultiply(p.quaternion);
      p = p.parent;
    }
    return out;
  }

  /** 현재(기본 자세) 발 위치를 고정점으로 저장 */
  capture(): void {
    const r = this.rig;
    r.root.updateMatrixWorld(true);
    this.invRoot.copy(r.root.matrixWorld).invert();
    for (const side of ['left', 'right'] as const) {
      const foot = r.get(`${side}Foot`);
      if (!foot || !r.get(`${side}UpperLeg`) || !r.get(`${side}LowerLeg`)) continue;
      this.targets.set(side, { footPos: this.charPos(foot, new THREE.Vector3()), footQ: this.charQ(foot, new THREE.Quaternion()) });
    }
  }

  /** 호출 전에 root.updateMatrixWorld(true) 가 되어 있어야 한다 */
  solve(): void {
    if (!this.enabled) return;
    const r = this.rig;
    this.invRoot.copy(r.root.matrixWorld).invert();
    for (const [side, tgt] of this.targets) {
      const upper = r.get(`${side}UpperLeg`)!;
      const lower = r.get(`${side}LowerLeg`)!;
      const foot = r.get(`${side}Foot`)!;
      const a = this.charPos(upper, _a);
      const b = this.charPos(lower, _b);
      const c = this.charPos(foot, _c);
      const t = tgt.footPos;
      const l1 = a.distanceTo(b);
      const l2 = b.distanceTo(c);
      const d = Math.max(1e-4, Math.min(a.distanceTo(t), (l1 + l2) * 0.9995));
      const dirT = _d.copy(t).sub(a).normalize();
      const n = _n.copy(dirT).cross(POLE).normalize();
      const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
      const sinA = Math.sqrt(1 - cosA * cosA);
      const inPlane = _p.copy(n).cross(dirT).normalize();
      const bDes = _e.copy(a).addScaledVector(dirT, cosA * l1).addScaledVector(inPlane, sinA * l1);

      this.rotate(upper, _f.copy(b).sub(a).normalize(), _g.copy(bDes).sub(a).normalize());
      upper.updateMatrixWorld(true);
      const b2 = this.charPos(lower, _b);
      const c2 = this.charPos(foot, _c);
      this.rotate(lower, _f.copy(c2).sub(b2).normalize(), _g.copy(t).sub(b2).normalize());
      lower.updateMatrixWorld(true);
      // 발은 바닥에 평평하게
      const parentQ = this.charQ(lower, _q1);
      foot.quaternion.copy(parentQ.invert().multiply(_q2.copy(tgt.footQ)));
      foot.updateMatrixWorld(true);
    }
  }

  private rotate(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
    if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
    const delta = _q1.setFromUnitVectors(from, to);
    const world = this.charQ(bone, _q2);
    const parentQ = bone.parent && bone.parent !== this.rig.root ? this.charQ(bone.parent, _q3) : _q3.identity();
    bone.quaternion.copy(parentQ.invert().multiply(delta.multiply(world)));
  }
}

const POLE = new THREE.Vector3(0, 0, 1);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _f = new THREE.Vector3();
const _g = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
