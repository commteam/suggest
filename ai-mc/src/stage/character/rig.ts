// 모델마다 다른 본/블렌드셰이프 이름을 표준 키로 매핑하고, 휴지(rest) 자세 정보를 보관한다.
// "캐릭터 공간" = 모델 루트의 로컬 공간 (+Y 위, +Z 정면, +X 캐릭터의 왼쪽)

import * as THREE from 'three';

export const SIDES = ['left', 'right'] as const;
export type Side = (typeof SIDES)[number];
export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'] as const;
export type Finger = (typeof FINGERS)[number];

const CORE = [
  'hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftEye', 'rightEye',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
] as const;

const FINGER_KEYS = SIDES.flatMap((s) => FINGERS.flatMap((f) => [1, 2, 3].map((n) => `${s}${f}${n}`)));
export const BONE_KEYS: string[] = [...CORE, ...FINGER_KEYS];
export type BoneKey = string;

/** 자동 인식용 후보 이름 (비교 시 소문자·영숫자만, mixamorig 접두사 제거) */
function candidates(key: string): string[] {
  const m = key.match(/^(left|right)(.*)$/);
  const side = m?.[1] ?? '';
  const rest = m?.[2] ?? key;
  const S = side === 'left' ? 'Left' : 'Right';
  const s = side === 'left' ? 'L' : 'R';
  const l = side === 'left' ? 'l' : 'r';
  const fixed: Record<string, string[]> = {
    hips: ['Hips', 'CC_Base_Hip', 'Hip', 'J_Bip_C_Hips', 'pelvis', 'root_hips'],
    spine: ['Spine', 'CC_Base_Waist', 'J_Bip_C_Spine', 'spine_01', 'Spine01'],
    chest: ['Spine1', 'CC_Base_Spine01', 'J_Bip_C_Chest', 'spine_02', 'Chest', 'Spine02'],
    upperChest: ['Spine2', 'CC_Base_Spine02', 'J_Bip_C_UpperChest', 'spine_03', 'UpperChest', 'Spine03'],
    neck: ['Neck', 'CC_Base_NeckTwist01', 'J_Bip_C_Neck', 'neck_01', 'Neck1'],
    head: ['Head', 'CC_Base_Head', 'J_Bip_C_Head'],
  };
  if (fixed[key]) return fixed[key];
  const sided: Record<string, string[]> = {
    Eye: [`${S}Eye`, `CC_Base_${s}_Eye`, `J_Adj_${s}_FaceEye`, `eye_${l}`, `Eye_${s}`, `${S}_Eye`],
    Shoulder: [`${S}Shoulder`, `CC_Base_${s}_Clavicle`, `J_Bip_${s}_Shoulder`, `clavicle_${l}`],
    UpperArm: [`${S}Arm`, `CC_Base_${s}_Upperarm`, `J_Bip_${s}_UpperArm`, `upperarm_${l}`, `${S}UpperArm`],
    LowerArm: [`${S}ForeArm`, `CC_Base_${s}_Forearm`, `J_Bip_${s}_LowerArm`, `lowerarm_${l}`, `${S}LowerArm`],
    Hand: [`${S}Hand`, `CC_Base_${s}_Hand`, `J_Bip_${s}_Hand`, `hand_${l}`],
    UpperLeg: [`${S}UpLeg`, `CC_Base_${s}_Thigh`, `J_Bip_${s}_UpperLeg`, `thigh_${l}`, `${S}UpperLeg`],
    LowerLeg: [`${S}Leg`, `CC_Base_${s}_Calf`, `J_Bip_${s}_LowerLeg`, `calf_${l}`, `${S}LowerLeg`],
    Foot: [`${S}Foot`, `CC_Base_${s}_Foot`, `J_Bip_${s}_Foot`, `foot_${l}`],
    Toes: [`${S}ToeBase`, `CC_Base_${s}_ToeBase`, `J_Bip_${s}_ToeBase`, `ball_${l}`, `${S}Toes`],
  };
  if (sided[rest]) return sided[rest];
  const fm = rest.match(/^(Thumb|Index|Middle|Ring|Little)(\d)$/);
  if (fm) {
    const f = fm[1];
    const n = fm[2];
    const mix = f === 'Little' ? 'Pinky' : f;
    return [`${S}Hand${mix}${n}`, `CC_Base_${s}_${mix}${n}`, `J_Bip_${s}_${f}${n}`, `${f.toLowerCase()}_0${n}_${l}`, `${S}${f}${n}`];
  }
  return [];
}

export function normName(n: string): string {
  return n.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^mixamorig\d*/, '');
}

export interface MorphTarget {
  mesh: THREE.Mesh;
  index: number;
}

/** ARKit 이름 → 다른 제작 도구의 흔한 이름 */
const MORPH_ALIASES: Record<string, string[]> = {
  eyeBlinkLeft: ['Eye_Blink_L', 'EyeBlink_L', 'blink_L', 'Blink_L', 'eyeBlink_L'],
  eyeBlinkRight: ['Eye_Blink_R', 'EyeBlink_R', 'blink_R', 'Blink_R', 'eyeBlink_R'],
  jawOpen: ['Jaw_Open', 'mouthOpen', 'Mouth_Open', 'JawOpen'],
  mouthSmileLeft: ['Mouth_Smile_L', 'mouthSmile_L', 'MouthSmile_L'],
  mouthSmileRight: ['Mouth_Smile_R', 'mouthSmile_R', 'MouthSmile_R'],
  mouthFunnel: ['Mouth_Funnel', 'MouthFunnel'],
  mouthPucker: ['Mouth_Pucker', 'MouthPucker'],
  mouthClose: ['Mouth_Close', 'MouthClose'],
  browInnerUp: ['Brow_Raise_Inner_L', 'BrowInnerUp', 'browInnerUp_L'],
  browOuterUpLeft: ['Brow_Raise_Outer_L', 'BrowOuterUp_L'],
  browOuterUpRight: ['Brow_Raise_Outer_R', 'BrowOuterUp_R'],
  browDownLeft: ['Brow_Drop_L', 'BrowDown_L'],
  browDownRight: ['Brow_Drop_R', 'BrowDown_R'],
  cheekSquintLeft: ['Cheek_Raise_L', 'CheekSquint_L'],
  cheekSquintRight: ['Cheek_Raise_R', 'CheekSquint_R'],
  eyeSquintLeft: ['Eye_Squint_L', 'EyeSquint_L'],
  eyeSquintRight: ['Eye_Squint_R', 'EyeSquint_R'],
  eyeWideLeft: ['Eye_Wide_L', 'EyeWide_L'],
  eyeWideRight: ['Eye_Wide_R', 'EyeWide_R'],
};

export class Rig {
  readonly bones = new Map<BoneKey, THREE.Object3D>();
  readonly parentKey = new Map<BoneKey, BoneKey | null>();
  readonly restLocalQ = new Map<BoneKey, THREE.Quaternion>();
  readonly restLocalP = new Map<BoneKey, THREE.Vector3>();
  /** 캐릭터 공간 회전/위치 (휴지 자세) */
  readonly restQ = new Map<BoneKey, THREE.Quaternion>();
  readonly restP = new Map<BoneKey, THREE.Vector3>();
  /** 부모의 캐릭터 공간 회전 (본이 아닌 부모도 포함) */
  readonly parentRestQ = new Map<BoneKey, THREE.Quaternion>();
  /** 부모의 캐릭터 공간 → 로컬 변환 스케일 (위치 오프셋 변환용) */
  readonly parentRestMatInv = new Map<BoneKey, THREE.Matrix4>();
  readonly morphs = new Map<string, MorphTarget[]>();
  readonly morphMeshes = new Set<THREE.Mesh>();
  readonly missingBones: string[] = [];
  /** 모델 높이 (m, 캐릭터 공간) */
  height = 1.65;

  constructor(
    readonly root: THREE.Object3D,
    boneOverrides: Record<string, string>,
    private morphOverrides: Record<string, string | string[]>,
  ) {
    const byNorm = new Map<string, THREE.Object3D>();
    root.traverse((o) => {
      const isBone = (o as THREE.Bone).isBone || o.type === 'Object3D' || o.type === 'Group';
      if (isBone && o.name && !byNorm.has(normName(o.name))) byNorm.set(normName(o.name), o);
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.morphTargetDictionary) {
        this.morphMeshes.add(mesh);
        for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
          const k = normName(name);
          if (!this.morphs.has(k)) this.morphs.set(k, []);
          this.morphs.get(k)!.push({ mesh, index });
        }
      }
    });
    for (const key of BONE_KEYS) {
      const names = boneOverrides[key] ? [boneOverrides[key]] : candidates(key);
      let found: THREE.Object3D | undefined;
      for (const n of names) {
        found = byNorm.get(normName(n));
        if (found) break;
      }
      if (found) this.bones.set(key, found);
      else if (!key.match(/(Thumb|Index|Middle|Ring|Little)[23]$/) && !key.endsWith('Toes')) this.missingBones.push(key);
    }
    this.captureRest();
  }

  /** 현재 노드 변환을 휴지 자세로 기록 */
  captureRest(): void {
    const saved = { p: this.root.position.clone(), q: this.root.quaternion.clone(), s: this.root.scale.clone(), parent: this.root.parent };
    this.root.position.set(0, 0, 0);
    this.root.quaternion.identity();
    this.root.scale.set(1, 1, 1);
    this.root.updateMatrixWorld(true);
    const invRoot = this.root.matrixWorld.clone().invert();
    const tmpP = new THREE.Vector3();
    const tmpS = new THREE.Vector3();
    const box = new THREE.Box3();
    const m = new THREE.Matrix4();
    for (const [key, bone] of this.bones) {
      this.restLocalQ.set(key, bone.quaternion.clone());
      this.restLocalP.set(key, bone.position.clone());
      m.multiplyMatrices(invRoot, bone.matrixWorld);
      const q = new THREE.Quaternion();
      m.decompose(tmpP, q, tmpS);
      this.restQ.set(key, q);
      this.restP.set(key, tmpP.clone());
      const pm = new THREE.Matrix4();
      if (bone.parent && bone.parent !== this.root) pm.multiplyMatrices(invRoot, bone.parent.matrixWorld);
      const pq = new THREE.Quaternion();
      pm.decompose(new THREE.Vector3(), pq, new THREE.Vector3());
      this.parentRestQ.set(key, pq);
      this.parentRestMatInv.set(key, pm.clone().invert());
      // 표준 키 상의 부모 찾기
      let p = bone.parent;
      let pk: string | null = null;
      while (p && p !== this.root && !pk) {
        for (const [k2, b2] of this.bones) if (b2 === p) pk = k2;
        p = p.parent;
      }
      this.parentKey.set(key, pk);
    }
    box.setFromObject(this.root, true);
    if (isFinite(box.max.y) && box.max.y > box.min.y) this.height = box.max.y - box.min.y;
    const head = this.restP.get('head');
    if (head && this.height < head.y) this.height = head.y + 0.15;
    this.root.position.copy(saved.p);
    this.root.quaternion.copy(saved.q);
    this.root.scale.copy(saved.s);
    this.root.updateMatrixWorld(true);
  }

  has(key: BoneKey): boolean {
    return this.bones.has(key);
  }

  get(key: BoneKey): THREE.Object3D | undefined {
    return this.bones.get(key);
  }

  /** 모든 본을 휴지 자세로 */
  resetPose(): void {
    for (const [key, bone] of this.bones) {
      bone.quaternion.copy(this.restLocalQ.get(key)!);
      bone.position.copy(this.restLocalP.get(key)!);
    }
  }

  /** 캐릭터 공간 회전 D 를 본에 앞쪽(부모 쪽)에서 곱한다: world' = D * world (휴지 부모 기준 근사) */
  applyCharRotation(key: BoneKey, d: THREE.Quaternion): void {
    const bone = this.bones.get(key);
    if (!bone) return;
    const pq = this.parentRestQ.get(key)!;
    _q.copy(pq).invert().multiply(d).multiply(pq);
    bone.quaternion.premultiply(_q);
  }

  /** 캐릭터 공간 위치 오프셋 (m) 을 본에 더한다 */
  applyCharOffset(key: BoneKey, offset: THREE.Vector3): void {
    const bone = this.bones.get(key);
    if (!bone) return;
    // 부모 변환의 선형 부분(회전+스케일)의 역으로 오프셋을 로컬 공간으로 옮긴다
    _m.copy(this.parentRestMatInv.get(key)!).setPosition(0, 0, 0);
    bone.position.add(_v.copy(offset).applyMatrix4(_m));
  }

  // ---------------- 블렌드셰이프

  private resolved = new Map<string, MorphTarget[] | null>();

  /** ARKit 등 표준 이름으로 모프 타깃을 찾는다 */
  findMorph(name: string): MorphTarget[] | null {
    if (this.resolved.has(name)) return this.resolved.get(name)!;
    const override = this.morphOverrides[name];
    const names = override ? (Array.isArray(override) ? override : [override]) : [name, ...(MORPH_ALIASES[name] ?? [])];
    let out: MorphTarget[] | null = null;
    for (const n of names) {
      const hit = this.morphs.get(normName(n));
      if (hit) {
        out = hit;
        break;
      }
    }
    this.resolved.set(name, out);
    return out;
  }

  hasMorph(name: string): boolean {
    return !!this.findMorph(name);
  }

  clearMorphs(): void {
    for (const mesh of this.morphMeshes) mesh.morphTargetInfluences?.fill(0);
  }

  setMorph(name: string, w: number): void {
    const t = this.findMorph(name);
    if (!t) return;
    for (const { mesh, index } of t) {
      const inf = mesh.morphTargetInfluences!;
      inf[index] = Math.max(inf[index], Math.min(1, Math.max(0, w)));
    }
  }
}

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
