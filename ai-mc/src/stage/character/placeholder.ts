// 임시 휴머노이드 모델: 실제 GLB 가 들어오기 전까지 전체 파이프라인을 검증하기 위한 절차적 마네킹.
// Mixamo 본 이름(mixamorigHips ...)과 ARKit 블렌드셰이프 이름을 그대로 써서
// 실제 모델로 교체해도 나머지 코드가 같은 경로로 동작한다.

import * as THREE from 'three';

type V3 = [number, number, number];

// 캐릭터 공간(발 중앙 원점, +Z 정면) 기준 본 위치 (T-포즈)
const SKELETON: { name: string; parent: string | null; pos: V3 }[] = [];
function bone(name: string, parent: string | null, pos: V3): void {
  SKELETON.push({ name, parent, pos });
}
bone('Hips', null, [0, 0.95, 0]);
bone('Spine', 'Hips', [0, 1.03, -0.005]);
bone('Spine1', 'Spine', [0, 1.13, -0.008]);
bone('Spine2', 'Spine1', [0, 1.24, -0.01]);
bone('Neck', 'Spine2', [0, 1.4, -0.015]);
bone('Head', 'Neck', [0, 1.49, -0.005]);
bone('HeadTop_End', 'Head', [0, 1.66, -0.005]);
bone('LeftEye', 'Head', [0.031, 1.565, 0.086]);
bone('RightEye', 'Head', [-0.031, 1.565, 0.086]);
for (const [S, sx] of [
  ['Left', 1],
  ['Right', -1],
] as const) {
  bone(`${S}Shoulder`, 'Spine2', [0.03 * sx, 1.36, -0.015]);
  bone(`${S}Arm`, `${S}Shoulder`, [0.16 * sx, 1.35, -0.02]);
  bone(`${S}ForeArm`, `${S}Arm`, [0.42 * sx, 1.35, -0.02]);
  bone(`${S}Hand`, `${S}ForeArm`, [0.66 * sx, 1.35, -0.02]);
  const hx = 0.66 * sx;
  const fingers: [string, number, number, number[]][] = [
    ['Thumb', 0.022, 0.03, [0.035, 0.03, 0.025]],
    ['Index', 0.078, 0.022, [0.04, 0.025, 0.02]],
    ['Middle', 0.082, 0.004, [0.043, 0.028, 0.021]],
    ['Ring', 0.078, -0.014, [0.04, 0.026, 0.02]],
    ['Pinky', 0.07, -0.03, [0.032, 0.02, 0.017]],
  ];
  for (const [f, dx, dz, segs] of fingers) {
    let x = hx + dx * sx;
    let z = -0.02 + dz;
    const y = f === 'Thumb' ? 1.338 : 1.35;
    let parent = `${S}Hand`;
    for (let i = 0; i < 3; i++) {
      const name = `${S}Hand${f}${i + 1}`;
      bone(name, parent, [x, y, z]);
      parent = name;
      if (f === 'Thumb') {
        x += segs[i] * 0.72 * sx;
        z += segs[i] * 0.7;
      } else x += segs[i] * sx;
    }
    bone(`${S}Hand${f}4`, parent, [x, y, z]);
  }
  bone(`${S}UpLeg`, 'Hips', [0.088 * sx, 0.9, 0]);
  bone(`${S}Leg`, `${S}UpLeg`, [0.085 * sx, 0.5, 0.008]);
  bone(`${S}Foot`, `${S}Leg`, [0.083 * sx, 0.085, -0.012]);
  bone(`${S}ToeBase`, `${S}Foot`, [0.083 * sx, 0.018, 0.105]);
}

// ------------------------------------------------------------ 재질

function mats() {
  const skin = new THREE.MeshPhysicalMaterial({ color: 0xe9c4a8, roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color(0xffd9c8), sheenRoughness: 0.6 });
  const jacket = new THREE.MeshPhysicalMaterial({ color: 0x1b2742, roughness: 0.78, sheen: 0.6, sheenColor: new THREE.Color(0x56627e), sheenRoughness: 0.5 });
  const lapel = new THREE.MeshPhysicalMaterial({ color: 0x141d33, roughness: 0.5, sheen: 0.5, sheenColor: new THREE.Color(0x5a6688) });
  const blouse = new THREE.MeshPhysicalMaterial({ color: 0xf5f3ef, roughness: 0.6, sheen: 0.3 });
  const skirt = new THREE.MeshPhysicalMaterial({ color: 0x18223a, roughness: 0.8, sheen: 0.5, sheenColor: new THREE.Color(0x4f5a76) });
  const stocking = new THREE.MeshPhysicalMaterial({ color: 0xc9a48c, roughness: 0.45, sheen: 0.6, sheenColor: new THREE.Color(0xf0d0c0) });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x0c0c10, roughness: 0.25, metalness: 0.1 });
  const hair = new THREE.MeshPhysicalMaterial({ color: 0x2a1a14, roughness: 0.45, sheen: 0.8, sheenColor: new THREE.Color(0x6b4b3a), sheenRoughness: 0.35 });
  const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.2 });
  const iris = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.15 });
  const pupil = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.1 });
  const lip = new THREE.MeshPhysicalMaterial({ color: 0xb5585f, roughness: 0.35, clearcoat: 0.3 });
  const mouthIn = new THREE.MeshStandardMaterial({ color: 0x3a1214, roughness: 0.9 });
  const brow = new THREE.MeshStandardMaterial({ color: 0x2a1a14, roughness: 0.8 });
  const button = new THREE.MeshStandardMaterial({ color: 0x0f1424, roughness: 0.3, metalness: 0.2 });
  return { skin, jacket, lapel, blouse, skirt, stocking, shoe, hair, eyeWhite, iris, pupil, lip, mouthIn, brow, button };
}

// ------------------------------------------------------------ 도형 도우미

function shadowed<T extends THREE.Mesh>(m: T): T {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** a→b 구간을 잇는 테이퍼 캡슐 (본 로컬 공간 기준) */
function segment(a: THREE.Vector3, b: THREE.Vector3, r1: number, r2: number, mat: THREE.Material, squash = 1): THREE.Mesh {
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(r2, r1, len, 20, 1, false);
  const cap1 = new THREE.SphereGeometry(r1, 20, 10);
  cap1.translate(0, -len / 2, 0);
  const cap2 = new THREE.SphereGeometry(r2, 20, 10);
  cap2.translate(0, len / 2, 0);
  const merged = mergeGeos([geo, cap1, cap2]);
  merged.scale(1, 1, squash);
  const mesh = shadowed(new THREE.Mesh(merged, mat));
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
}

function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  let off = 0;
  for (const g of geos) {
    const gi = g.index ? g : g.toNonIndexed();
    const p = gi.getAttribute('position');
    const n = gi.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    if (gi.index) for (let i = 0; i < gi.index.count; i++) idx.push(gi.index.getX(i) + off);
    else for (let i = 0; i < p.count; i++) idx.push(i + off);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

/** y 범위별 반지름 프로필로 만든 몸통 조각 (타원 단면) */
function lathe(profile: [number, number][], mat: THREE.Material, depth = 0.72, segments = 32): THREE.Mesh {
  // LatheGeometry는 아래→위 순서일 때 바깥쪽을 향한 면을 만든다.
  const ordered = profile[0][1] > profile[profile.length - 1][1] ? [...profile].reverse() : profile;
  const pts = ordered.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.scale(1, 1, depth);
  geo.computeVertexNormals();
  return shadowed(new THREE.Mesh(geo, mat));
}

function addMorphs(geo: THREE.BufferGeometry, targets: Record<string, (v: THREE.Vector3) => THREE.Vector3>): void {
  const base = geo.getAttribute('position');
  geo.morphAttributes.position = [];
  const v = new THREE.Vector3();
  for (const [name, fn] of Object.entries(targets)) {
    const arr = new Float32Array(base.count * 3);
    for (let i = 0; i < base.count; i++) {
      v.fromBufferAttribute(base, i);
      const d = fn(v.clone()).sub(v);
      arr[i * 3] = d.x;
      arr[i * 3 + 1] = d.y;
      arr[i * 3 + 2] = d.z;
    }
    const attr = new THREE.Float32BufferAttribute(arr, 3);
    attr.name = name;
    geo.morphAttributes.position.push(attr);
  }
  geo.morphTargetsRelative = true;
}

function morphMesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.updateMorphTargets();
  return m;
}

// ------------------------------------------------------------ 얼굴

function buildFace(head: THREE.Object3D, headWorld: THREE.Vector3, M: ReturnType<typeof mats>, eyeBones: Record<string, THREE.Object3D>): void {
  const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).sub(headWorld);

  // 머리(두상) + 턱
  const skull = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.093, 40, 28), M.skin));
  skull.scale.set(0.92, 1.12, 0.9);
  skull.position.copy(local(0, 1.575, 0.005));
  head.add(skull);
  const jaw = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.07, 32, 20), M.skin));
  jaw.scale.set(0.95, 0.85, 1.05);
  jaw.position.copy(local(0, 1.515, 0.012));
  head.add(jaw);
  const nose = shadowed(new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.034, 12), M.skin));
  nose.position.copy(local(0, 1.54, 0.094));
  nose.rotation.x = -0.35;
  head.add(nose);
  for (const sx of [1, -1]) {
    const ear = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), M.skin));
    ear.scale.set(0.45, 1.2, 0.85);
    ear.position.copy(local(0.086 * sx, 1.56, 0.0));
    head.add(ear);
  }

  // 머리카락: 단발 + 뒤로 묶은 머리
  const hairCap = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.1, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.56), M.hair));
  hairCap.scale.set(0.95, 1.12, 1.05);
  hairCap.position.copy(local(0, 1.585, -0.004));
  hairCap.rotation.x = -0.12;
  head.add(hairCap);
  const back = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.096, 32, 20), M.hair));
  back.scale.set(0.98, 1.05, 0.78);
  back.position.copy(local(0, 1.56, -0.035));
  head.add(back);
  const bun = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.045, 24, 16), M.hair));
  bun.position.copy(local(0, 1.545, -0.115));
  head.add(bun);
  for (const sx of [1, -1]) {
    const side = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 14), M.hair));
    side.scale.set(0.45, 1.15, 0.9);
    side.position.copy(local(0.078 * sx, 1.585, 0.01));
    head.add(side);
  }

  // 눈: 안구는 눈 본에(시선), 눈꺼풀은 머리에
  for (const [side, sx] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    const eb = eyeBones[side];
    const eyeR = 0.0135;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 24, 16), M.eyeWhite);
    ball.position.set(0, 0, -0.004);
    eb.add(ball);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0068, 24), M.iris);
    iris.position.set(0, 0, eyeR - 0.0035);
    eb.add(iris);
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.003, 16), M.pupil);
    pupil.position.set(0, 0, eyeR - 0.0032);
    eb.add(pupil);

    // 위 눈꺼풀: 구 껍질, thetaLength 를 바꾼 도형을 모프 타깃으로
    const lidGeo = (theta: number) => new THREE.SphereGeometry(eyeR * 1.12, 24, 12, 0, Math.PI * 2, 0, theta);
    const OPEN = 1.12;
    const geo = lidGeo(OPEN);
    const targets: [string, number][] = [
      [`eyeBlink${side}`, 2.0],
      [`eyeWide${side}`, 0.82],
      [`eyeSquint${side}`, 1.42],
    ];
    geo.morphAttributes.position = targets.map(([name, theta]) => {
      const a = lidGeo(theta).getAttribute('position');
      const b = geo.getAttribute('position');
      const arr = new Float32Array(b.count * 3);
      for (let i = 0; i < b.count * 3; i++) arr[i] = a.array[i] - b.array[i];
      const attr = new THREE.Float32BufferAttribute(arr, 3);
      attr.name = name;
      return attr;
    });
    geo.morphTargetsRelative = true;
    const lid = morphMesh(geo, M.skin);
    lid.rotation.x = 0.28; // 위쪽이 살짝 앞으로
    lid.position.copy(local(0.031 * sx, 1.565, 0.071));
    head.add(lid);

    // 눈썹
    const browGeo = new THREE.BoxGeometry(0.03, 0.0045, 0.006, 8, 1, 1);
    const inner = (v: THREE.Vector3) => (0.015 - v.x * sx) / 0.03; // 1 = 안쪽 끝
    addMorphs(browGeo, {
      browInnerUp: (v) => v.add(new THREE.Vector3(0, 0.008 * Math.max(0, inner(v)) ** 1.5, 0)),
      [`browOuterUp${side}`]: (v) => v.add(new THREE.Vector3(0, 0.007 * Math.max(0, 1 - inner(v)) ** 1.5, 0)),
      [`browDown${side}`]: (v) => v.add(new THREE.Vector3(0, -0.003 - 0.003 * Math.max(0, inner(v)), 0)),
    });
    const browMesh = morphMesh(browGeo, M.brow);
    browMesh.position.copy(local(0.033 * sx, 1.592, 0.086));
    browMesh.rotation.z = -0.12 * sx;
    browMesh.rotation.y = 0.18 * sx;
    head.add(browMesh);
  }

  // 입: 입술 링 + 입 안쪽. 같은 모프 이름을 두 메시에 모두 넣는다.
  const R = 0.019;
  const mouthMorphs = (scaleY: number): Record<string, (v: THREE.Vector3) => THREE.Vector3> => {
    const lower = (v: THREE.Vector3) => (v.y < 0 ? 1 : 0.15);
    const upper = (v: THREE.Vector3) => (v.y > 0 ? 1 : 0);
    const center = (v: THREE.Vector3) => Math.max(0, 1 - (v.x / (R * 1.3)) ** 2);
    const side = (v: THREE.Vector3, s: number) => Math.max(0, (v.x * s) / R);
    return {
      jawOpen: (v) => v.add(new THREE.Vector3(0, -0.02 * lower(v) * (0.35 + 0.65 * center(v)), -0.004 * lower(v))),
      mouthFunnel: (v) => v.set(v.x * 0.72, v.y * 1.25 + (v.y < 0 ? -0.004 : 0.003) * scaleY, v.z + 0.006),
      mouthPucker: (v) => v.set(v.x * 0.58, v.y * 0.85, v.z + 0.009),
      mouthClose: (v) => v.set(v.x, v.y * 0.5, v.z),
      mouthSmileLeft: (v) => v.add(new THREE.Vector3(0.003 * side(v, 1), 0.007 * side(v, 1) ** 2, -0.002 * side(v, 1))),
      mouthSmileRight: (v) => v.add(new THREE.Vector3(-0.003 * side(v, -1), 0.007 * side(v, -1) ** 2, -0.002 * side(v, -1))),
      mouthStretchLeft: (v) => v.add(new THREE.Vector3(0.005 * side(v, 1), -0.001 * side(v, 1), 0)),
      mouthStretchRight: (v) => v.add(new THREE.Vector3(-0.005 * side(v, -1), -0.001 * side(v, -1), 0)),
      mouthPressLeft: (v) => v.set(v.x, v.x > 0 ? v.y * 0.7 : v.y, v.z),
      mouthPressRight: (v) => v.set(v.x, v.x < 0 ? v.y * 0.7 : v.y, v.z),
      mouthRollLower: (v) => v.add(new THREE.Vector3(0, 0.004 * lower(v), -0.003 * lower(v))),
      mouthLowerDownLeft: (v) => v.add(new THREE.Vector3(0, -0.006 * lower(v) * (v.x >= 0 ? 1 : 0.4), 0)),
      mouthLowerDownRight: (v) => v.add(new THREE.Vector3(0, -0.006 * lower(v) * (v.x <= 0 ? 1 : 0.4), 0)),
      mouthUpperUpLeft: (v) => v.add(new THREE.Vector3(0, 0.004 * upper(v) * (v.x >= 0 ? 1 : 0.4), 0)),
      mouthUpperUpRight: (v) => v.add(new THREE.Vector3(0, 0.004 * upper(v) * (v.x <= 0 ? 1 : 0.4), 0)),
    };
  };
  const lipGeo = new THREE.TorusGeometry(R, 0.0052, 10, 48);
  lipGeo.scale(1, 0.36, 0.7);
  addMorphs(lipGeo, mouthMorphs(1));
  const lips = morphMesh(lipGeo, M.lip);
  lips.position.copy(local(0, 1.512, 0.091));
  head.add(lips);
  const cavGeo = new THREE.CircleGeometry(R * 0.98, 40);
  cavGeo.scale(1, 0.12, 1);
  addMorphs(cavGeo, mouthMorphs(1));
  const cav = morphMesh(cavGeo, M.mouthIn);
  cav.position.copy(local(0, 1.512, 0.0885));
  head.add(cav);
}

// ------------------------------------------------------------ 몸

export function buildPlaceholderCharacter(): THREE.Group {
  const M = mats();
  const root = new THREE.Group();
  root.name = 'PlaceholderCharacter';
  const bones = new Map<string, THREE.Bone>();
  const world = new Map<string, THREE.Vector3>();
  for (const b of SKELETON) {
    const bone = new THREE.Bone();
    bone.name = `mixamorig${b.name}`;
    const wp = new THREE.Vector3(...b.pos);
    world.set(b.name, wp);
    if (b.parent) {
      bone.position.copy(wp.clone().sub(world.get(b.parent)!));
      bones.get(b.parent)!.add(bone);
    } else {
      bone.position.copy(wp);
      root.add(bone);
    }
    bones.set(b.name, bone);
  }
  const B = (n: string) => bones.get(n)!;
  const W = (n: string) => world.get(n)!;
  const at = (owner: string, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).sub(W(owner));

  // 골반 + 스커트 (Hips)
  const skirt = lathe(
    [
      [0.0, 1.0],
      [0.135, 1.0],
      [0.158, 0.95],
      [0.17, 0.86],
      [0.172, 0.76],
      [0.168, 0.62],
      [0.166, 0.555],
      [0.0, 0.555],
    ],
    M.skirt,
    0.84,
  );
  skirt.position.copy(at('Hips', 0, 0, 0.005));
  B('Hips').add(skirt);

  // 허리 (Spine) - 블라우스가 보이는 V 아래쪽은 재킷
  const waist = lathe(
    [
      [0.0, 0.985],
      [0.14, 0.985],
      [0.128, 1.04],
      [0.125, 1.1],
      [0.0, 1.1],
    ],
    M.jacket,
    0.7,
  );
  waist.position.copy(at('Spine', 0, 0, 0.005));
  B('Spine').add(waist);

  // 가슴 (Spine1~Spine2)
  const chest = lathe(
    [
      [0.0, 1.08],
      [0.128, 1.08],
      [0.142, 1.14],
      [0.152, 1.2],
      [0.155, 1.26],
      [0.15, 1.31],
      [0.13, 1.355],
      [0.07, 1.385],
      [0.0, 1.39],
    ],
    M.jacket,
    0.74,
  );
  chest.position.copy(at('Spine1', 0, 0, 0.0));
  B('Spine1').add(chest);
  // 가슴 볼륨
  for (const sx of [1, -1]) {
    const bust = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.052, 24, 16), M.jacket));
    bust.scale.set(1, 0.85, 0.55);
    bust.position.copy(at('Spine2', 0.058 * sx, 1.215, 0.072));
    B('Spine2').add(bust);
  }
  // 블라우스 V + 라펠
  const vShape = new THREE.Shape();
  vShape.moveTo(-0.055, 0.12);
  vShape.lineTo(0.055, 0.12);
  vShape.lineTo(0.0, -0.01);
  vShape.closePath();
  const vGeo = new THREE.ShapeGeometry(vShape);
  const blouse = new THREE.Mesh(vGeo, M.blouse);
  blouse.position.copy(at('Spine2', 0, 1.255, 0.118));
  blouse.rotation.x = -0.3;
  B('Spine2').add(blouse);
  for (const sx of [1, -1]) {
    const lap = new THREE.Shape();
    lap.moveTo(0, 0);
    lap.lineTo(0.06 * sx, 0.13);
    lap.lineTo(0.085 * sx, 0.1);
    lap.lineTo(0.03 * sx, -0.02);
    lap.closePath();
    const lapMesh = shadowed(new THREE.Mesh(new THREE.ExtrudeGeometry(lap, { depth: 0.004, bevelEnabled: false }), M.lapel));
    lapMesh.position.copy(at('Spine2', 0, 1.245, 0.119));
    lapMesh.rotation.x = -0.28;
    B('Spine2').add(lapMesh);
  }
  for (const y of [1.06, 1.11]) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 16), M.button);
    btn.rotation.x = Math.PI / 2;
    btn.position.copy(at('Spine', 0, y, 0.1));
    B('Spine').add(btn);
  }

  // 목
  B('Neck').add(segment(at('Neck', 0, 1.37, -0.01), at('Neck', 0, 1.5, 0.0), 0.046, 0.04, M.skin));
  // 블라우스 칼라
  const collar = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.04, 24, 1, true), M.blouse));
  collar.position.copy(at('Spine2', 0, 1.385, -0.012));
  B('Spine2').add(collar);

  // 팔
  for (const [S, sx] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    B(`${S}Shoulder`).add(segment(at(`${S}Shoulder`, 0.05 * sx, 1.355, -0.015), at(`${S}Shoulder`, 0.17 * sx, 1.345, -0.02), 0.058, 0.052, M.jacket, 0.85));
    B(`${S}Arm`).add(segment(at(`${S}Arm`, 0.16 * sx, 1.35, -0.02), at(`${S}Arm`, 0.42 * sx, 1.35, -0.02), 0.047, 0.04, M.jacket));
    B(`${S}ForeArm`).add(segment(at(`${S}ForeArm`, 0.42 * sx, 1.35, -0.02), at(`${S}ForeArm`, 0.62 * sx, 1.35, -0.02), 0.039, 0.033, M.jacket));
    // 소매 끝 블라우스 커프스
    B(`${S}ForeArm`).add(segment(at(`${S}ForeArm`, 0.615 * sx, 1.35, -0.02), at(`${S}ForeArm`, 0.64 * sx, 1.35, -0.02), 0.03, 0.028, M.blouse));
    // 손바닥
    const palm = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.07, 2, 1, 2), M.skin));
    palm.position.copy(at(`${S}Hand`, (0.66 + 0.04) * sx, 1.35, -0.02));
    B(`${S}Hand`).add(palm);
    B(`${S}Hand`).add(segment(at(`${S}Hand`, 0.64 * sx, 1.35, -0.02), at(`${S}Hand`, 0.665 * sx, 1.35, -0.02), 0.026, 0.028, M.skin));
    for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
      for (let i = 1; i <= 3; i++) {
        const n = `${S}Hand${f}${i}`;
        const nn = `${S}Hand${f}${i + 1}`;
        const r = f === 'Thumb' ? 0.0095 : f === 'Pinky' ? 0.0072 : 0.0082;
        B(n).add(segment(new THREE.Vector3(), W(nn).clone().sub(W(n)), r * (1 - i * 0.06), r * (1 - (i + 1) * 0.06), M.skin));
      }
    }
    // 다리
    B(`${S}UpLeg`).add(segment(at(`${S}UpLeg`, 0.088 * sx, 0.88, 0), at(`${S}UpLeg`, 0.085 * sx, 0.5, 0.008), 0.068, 0.048, M.stocking));
    B(`${S}Leg`).add(segment(at(`${S}Leg`, 0.085 * sx, 0.5, 0.008), at(`${S}Leg`, 0.083 * sx, 0.095, -0.012), 0.046, 0.029, M.stocking));
    // 펌프스
    const shoeGeo = new THREE.BoxGeometry(0.07, 0.05, 0.2, 3, 2, 4);
    const sp = shoeGeo.getAttribute('position');
    for (let i = 0; i < sp.count; i++) {
      const z = sp.getZ(i);
      const y = sp.getY(i);
      const taper = 1 - Math.max(0, z) * 3.2;
      sp.setX(i, sp.getX(i) * taper);
      // 굽: 뒤쪽이 높다
      sp.setY(i, y + (z < 0 ? 0.035 * (-z / 0.1) : -0.01 * (z / 0.1)) + (y > 0 ? -0.012 * Math.max(0, z / 0.1) : 0));
    }
    shoeGeo.computeVertexNormals();
    const shoe = shadowed(new THREE.Mesh(shoeGeo, M.shoe));
    shoe.position.copy(at(`${S}Foot`, 0.083 * sx, 0.03, 0.045));
    B(`${S}Foot`).add(shoe);
  }

  buildFace(B('Head'), W('Head'), M, { Left: B('LeftEye'), Right: B('RightEye') });
  root.userData.placeholder = true;
  return root;
}
