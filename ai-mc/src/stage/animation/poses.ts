// 사회자 기본 자세(대기 변형 여러 개)와 절차적 제스처 라이브러리.
// 방향은 캐릭터 공간: +X 캐릭터의 왼쪽, +Y 위, +Z 정면(관객 쪽).
// 제스처는 "왼팔 기준"으로 정의하고, side 가 right 이면 좌우 대칭으로 쓴다.

import type { GestureId } from '@shared/types';
import { mirrorPose, symmetric, type BoneSpec, type PoseSpec, type V3 } from './poseCompiler';

export interface PoseTuning {
  armsOut: number;
  handHeight: number;
  fingerCurl: number;
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** 앞으로 손을 모은 사회자 자세 변형들 */
export function basePoses(t: PoseTuning): Record<string, PoseSpec> {
  const o = t.armsOut;
  const h = t.handHeight;
  const c = t.fingerCurl;
  const make = (upper: V3, lower: V3, hand: V3, twist: number, rightOffset: V3 = [0, 0, 0]): PoseSpec => {
    const left: Record<string, BoneSpec> = {
      UpperArm: { dir: add(upper, [o, 0, 0]) },
      LowerArm: { dir: add(lower, [0, h, 0]), twist: 0 },
      Hand: { dir: hand, twist },
    };
    const bones = symmetric(left);
    // 오른손을 살짝 위에 겹치게 (완전 대칭이면 어색함)
    if (bones.rightLowerArm?.dir) bones.rightLowerArm.dir = add(bones.rightLowerArm.dir, rightOffset);
    return { bones, leftHand: { curl: c, thumb: c * 0.6 }, rightHand: { curl: c * 0.9, thumb: c * 0.5 } };
  };
  return {
    clasp: make([0.12, -0.95, 0.22], [-0.6, -0.5, 0.62], [-0.82, -0.36, 0.44], 10, [0, 0.03, 0.03]),
    claspLow: make([0.1, -0.97, 0.16], [-0.5, -0.66, 0.56], [-0.76, -0.5, 0.42], 6, [0, 0.02, 0.02]),
    claspHigh: make([0.14, -0.92, 0.3], [-0.64, -0.28, 0.72], [-0.84, -0.18, 0.5], 14, [0, 0.04, 0.03]),
    claspRelaxed: {
      ...make([0.11, -0.96, 0.2], [-0.56, -0.55, 0.6], [-0.8, -0.42, 0.42], 8, [0, 0.03, 0.02]),
      leftHand: { curl: c * 0.7, thumb: c * 0.4 },
    },
  };
}

export interface GestureKey {
  t: number;
  /** null = 기본 자세 */
  pose: PoseSpec | null;
}

export interface GestureDef {
  id: GestureId;
  keys: GestureKey[];
  /** 왼팔 기준 정의라 좌우 선택 가능 */
  sided: boolean;
  /** 이 시점(초)에 머리 끄덕임 등 강조 */
  accentAt?: number[];
  /** 제스처 동안 잠시 덧붙일 표정 */
  expression?: Record<string, number>;
}

// ---- 자주 쓰는 팔 모양
const palmUpForward = (spread: number, height: number): Record<string, BoneSpec> => ({
  UpperArm: { dir: [0.25 + spread * 0.5, -0.86 + height * 0.2, 0.42] },
  LowerArm: { dir: [0.12 + spread, -0.08 + height, 0.98], twist: -70 },
  Hand: { dir: [0.18 + spread, 0.0 + height, 0.98], twist: -25 },
});

const bow = (deg: number): Record<string, BoneSpec> => ({
  spine: { rot: [deg * 0.3, 0, 0] },
  chest: { rot: [deg * 0.3, 0, 0] },
  upperChest: { rot: [deg * 0.2, 0, 0] },
  neck: { rot: [deg * 0.1, 0, 0] },
  head: { rot: [deg * 0.25, 0, 0] },
});

export const GESTURE_DEFS: Record<GestureId, GestureDef> = {
  bow_light: {
    id: 'bow_light',
    sided: false,
    keys: [
      { t: 0, pose: null },
      { t: 0.5, pose: { bones: bow(16) } },
      { t: 0.95, pose: { bones: bow(15) } },
      { t: 1.65, pose: null },
    ],
    expression: { mouthSmileLeft: 0.25, mouthSmileRight: 0.25 },
  },
  bow_formal: {
    id: 'bow_formal',
    sided: false,
    keys: [
      { t: 0, pose: null },
      { t: 0.85, pose: { bones: bow(34) } },
      { t: 1.75, pose: { bones: bow(33) } },
      { t: 2.75, pose: null },
    ],
    expression: { mouthSmileLeft: 0.2, mouthSmileRight: 0.2 },
  },
  welcome: {
    id: 'welcome',
    sided: false,
    keys: [
      { t: 0, pose: null },
      {
        t: 0.6,
        pose: {
          bones: { ...symmetric(palmUpForward(0.55, 0.05)), upperChest: { rot: [-3, 0, 0] }, head: { rot: [-3, 0, 0] } },
          leftHand: { curl: 0.12, thumb: 0.05 },
          rightHand: { curl: 0.12, thumb: 0.05 },
        },
      },
      {
        t: 1.7,
        pose: {
          bones: { ...symmetric(palmUpForward(0.62, 0.02)), upperChest: { rot: [-2, 0, 0] } },
          leftHand: { curl: 0.15, thumb: 0.08 },
          rightHand: { curl: 0.15, thumb: 0.08 },
        },
      },
      { t: 2.5, pose: null },
    ],
    accentAt: [0.6],
    expression: { mouthSmileLeft: 0.35, mouthSmileRight: 0.35, browInnerUp: 0.15 },
  },
  introduce: {
    id: 'introduce',
    sided: true,
    keys: [
      { t: 0, pose: null },
      {
        t: 0.55,
        pose: {
          bones: {
            leftUpperArm: { dir: [0.55, -0.7, 0.45] },
            leftLowerArm: { dir: [0.78, -0.12, 0.62], twist: -75 },
            leftHand: { dir: [0.8, 0.02, 0.6], twist: -25 },
            upperChest: { rot: [0, 6, 0] },
            neck: { rot: [0, 8, 0] },
            head: { rot: [2, 14, 0] },
          },
          leftHand: { curl: 0.08, thumb: 0.05 },
        },
      },
      {
        t: 1.35,
        pose: {
          bones: {
            leftUpperArm: { dir: [0.55, -0.72, 0.43] },
            leftLowerArm: { dir: [0.8, -0.15, 0.58], twist: -75 },
            leftHand: { dir: [0.82, 0.0, 0.57], twist: -25 },
            upperChest: { rot: [0, 3, 0] },
            head: { rot: [0, 2, 0] },
          },
          leftHand: { curl: 0.1, thumb: 0.05 },
        },
      },
      { t: 2.2, pose: null },
    ],
    expression: { mouthSmileLeft: 0.3, mouthSmileRight: 0.3 },
  },
  beat: {
    id: 'beat',
    sided: true,
    keys: [
      { t: 0, pose: null },
      {
        t: 0.32,
        pose: {
          bones: {
            leftUpperArm: { dir: [0.18, -0.9, 0.4] },
            leftLowerArm: { dir: [-0.05, 0.05, 1], twist: -40 },
            leftHand: { dir: [-0.05, 0.08, 1], twist: -20 },
          },
          leftHand: { curl: 0.3, thumb: 0.2 },
        },
      },
      {
        t: 0.5,
        pose: {
          bones: {
            leftUpperArm: { dir: [0.18, -0.92, 0.36] },
            leftLowerArm: { dir: [-0.05, -0.22, 0.97], twist: -40 },
            leftHand: { dir: [-0.05, -0.3, 0.95], twist: -20 },
          },
          leftHand: { curl: 0.32, thumb: 0.2 },
        },
      },
      { t: 1.15, pose: null },
    ],
    accentAt: [0.48],
  },
  applause: {
    id: 'applause',
    sided: false,
    keys: [{ t: 0, pose: null }, ...clapKeys(), { t: 2.55, pose: null }],
    expression: { mouthSmileLeft: 0.5, mouthSmileRight: 0.5, cheekSquintLeft: 0.25, cheekSquintRight: 0.25 },
  },
  thanks: {
    id: 'thanks',
    sided: false,
    keys: [
      { t: 0, pose: null },
      {
        t: 0.65,
        pose: {
          bones: {
            rightUpperArm: { dir: [-0.12, -0.9, 0.42] },
            rightLowerArm: { dir: [0.82, 0.42, 0.38], twist: 20 },
            rightHand: { dir: [0.7, 0.45, 0.25], twist: 10 },
          },
          rightHand: { curl: 0.12, thumb: 0.1 },
        },
      },
      {
        t: 1.2,
        pose: {
          bones: {
            rightUpperArm: { dir: [-0.12, -0.9, 0.42] },
            rightLowerArm: { dir: [0.82, 0.42, 0.38], twist: 20 },
            rightHand: { dir: [0.7, 0.45, 0.25], twist: 10 },
            ...bow(12),
          },
          rightHand: { curl: 0.12, thumb: 0.1 },
        },
      },
      {
        t: 1.75,
        pose: {
          bones: {
            rightUpperArm: { dir: [-0.12, -0.9, 0.4] },
            rightLowerArm: { dir: [0.8, 0.4, 0.4], twist: 20 },
            rightHand: { dir: [0.7, 0.42, 0.28], twist: 10 },
          },
          rightHand: { curl: 0.14, thumb: 0.1 },
        },
      },
      { t: 2.45, pose: null },
    ],
    expression: { mouthSmileLeft: 0.35, mouthSmileRight: 0.35, browInnerUp: 0.2 },
  },
  enumerate: {
    id: 'enumerate',
    sided: false,
    keys: [
      { t: 0, pose: null },
      {
        t: 0.5,
        pose: {
          bones: symmetric({
            UpperArm: { dir: [0.18, -0.9, 0.38] },
            LowerArm: { dir: [-0.05, -0.08, 1], twist: -55 },
            Hand: { dir: [0.0, -0.02, 1], twist: -20 },
          }),
          leftHand: { curl: 0.15 },
          rightHand: { curl: 0.15 },
        },
      },
      {
        t: 1.1,
        pose: {
          bones: {
            ...symmetric({
              UpperArm: { dir: [0.18, -0.9, 0.38] },
              LowerArm: { dir: [-0.05, -0.08, 1], twist: -55 },
              Hand: { dir: [0.0, -0.02, 1], twist: -20 },
            }),
            leftUpperArm: { dir: [0.3, -0.86, 0.4] },
            leftLowerArm: { dir: [0.28, -0.02, 0.96], twist: -70 },
          },
          leftHand: { curl: 0.1 },
          rightHand: { curl: 0.15 },
        },
      },
      {
        t: 1.75,
        pose: {
          bones: {
            ...symmetric({
              UpperArm: { dir: [0.3, -0.86, 0.4] },
              LowerArm: { dir: [0.28, -0.02, 0.96], twist: -70 },
              Hand: { dir: [0.25, 0.0, 0.97], twist: -20 },
            }),
          },
          leftHand: { curl: 0.1 },
          rightHand: { curl: 0.1 },
        },
      },
      { t: 2.6, pose: null },
    ],
    accentAt: [1.1, 1.75],
  },
  closing: {
    id: 'closing',
    sided: false,
    keys: [
      { t: 0, pose: null },
      { t: 0.55, pose: { bones: closingHands() } },
      { t: 1.15, pose: { bones: { ...closingHands(), ...bow(20) } } },
      { t: 1.9, pose: { bones: { ...closingHands(), ...bow(19) } } },
      { t: 2.9, pose: null },
    ],
    expression: { mouthSmileLeft: 0.35, mouthSmileRight: 0.35 },
  },
};

function closingHands(): Record<string, BoneSpec> {
  return symmetric({
    UpperArm: { dir: [0.13, -0.93, 0.3] },
    LowerArm: { dir: [-0.62, -0.32, 0.72] },
    Hand: { dir: [-0.84, -0.2, 0.5], twist: 14 },
  });
}

function clapKeys(): GestureKey[] {
  const apart = symmetric({
    UpperArm: { dir: [0.24, -0.86, 0.45] },
    LowerArm: { dir: [-0.1, 0.32, 0.94], twist: -10 },
    Hand: { dir: [-0.25, 0.4, 0.88], twist: -70 },
  });
  const together = symmetric({
    UpperArm: { dir: [0.2, -0.86, 0.46] },
    LowerArm: { dir: [-0.5, 0.3, 0.81], twist: -10 },
    Hand: { dir: [-0.55, 0.35, 0.76], twist: -70 },
  });
  const hands = { leftHand: { curl: 0.05, thumb: 0 }, rightHand: { curl: 0.05, thumb: 0 } };
  const keys: GestureKey[] = [{ t: 0.45, pose: { bones: apart, ...hands } }];
  let t = 0.45;
  for (let i = 0; i < 4; i++) {
    keys.push({ t: (t += 0.2), pose: { bones: together, ...hands } });
    keys.push({ t: (t += 0.22), pose: { bones: apart, ...hands } });
  }
  return keys;
}

/** side 에 맞게 키 프레임 자세를 대칭 */
export function sidedKeys(def: GestureDef, side: 'left' | 'right' | undefined): GestureKey[] {
  if (!def.sided || side !== 'right') return def.keys;
  return def.keys.map((k) => ({ t: k.t, pose: k.pose ? mirrorPose(k.pose) : null }));
}
