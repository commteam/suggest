// 아주그룹 CI 배지: 제공된 공식 CI 이미지를 그대로 텍스처로 쓴다(임의로 그리거나 변형하지 않음).
// 가슴 본의 자식으로 붙여 호흡·제스처 때 옷과 함께 움직인다.
// 위치는 "가슴 본 기준 캐릭터 공간 오프셋"으로 지정해서 모델마다 본 축이 달라도 같은 자리에 붙는다.

import * as THREE from 'three';
import type { BadgeAdjust } from '@shared/types';
import type { CharacterConfig } from '../config';
import { assetUrl } from '../config';
import type { Rig } from './rig';

export interface BadgeHandle {
  object: THREE.Object3D;
  kind: 'image' | 'placeholder' | 'none';
  apply(adj: BadgeAdjust | null, mirror: boolean): void;
  dispose(): void;
}

async function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** 투명 여백을 잘라 실제 로고 영역의 비율을 구한다 (이미지 자체는 변형하지 않음) */
function trimmedCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  if (maxX < 0) return c;
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(c, minX, minY, w, h, 0, 0, w, h);
  return out;
}

function placeholderCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9aa1ab';
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 110px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CI', 128, 136);
  return c;
}

function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

export async function createBadge(rig: Rig, cfg: CharacterConfig['badge'], maxAnisotropy: number): Promise<BadgeHandle> {
  const boneKey = rig.has(cfg.bone) ? cfg.bone : rig.has('upperChest') ? 'upperChest' : rig.has('chest') ? 'chest' : 'spine';
  const bone = rig.get(boneKey);
  const group = new THREE.Group();
  group.name = 'AjouCIBadge';
  if (!bone) return { object: group, kind: 'none', apply() {}, dispose() {} };

  const img = await loadImage(assetUrl(cfg.image));
  const canvas = img ? trimmedCanvas(img) : placeholderCanvas();
  const kind: BadgeHandle['kind'] = img ? 'image' : 'placeholder';
  const aspect = canvas.width / Math.max(1, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;

  // 내부 단위: 가로 1 기준으로 만들고 group.scale 로 실제 크기 적용
  const w = 1;
  const h = 1 / aspect;
  const pad = 0.12;
  const plateShape = roundedRect(w + pad, h + pad, Math.min(w, h) * 0.18 + pad / 2);
  const plateGeo = new THREE.ExtrudeGeometry(plateShape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 3 });
  const plateMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.rimColor),
    metalness: 0.85,
    roughness: 0.22,
    clearcoat: 0.6,
    clearcoatRoughness: 0.15,
  });
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.z = -0.06;
  plate.castShadow = true;
  group.add(plate);

  const faceMat = new THREE.MeshPhysicalMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.02,
    metalness: cfg.metalness,
    roughness: cfg.roughness,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat);
  face.position.z = 0.032;
  group.add(face);

  // 몸에 붙이는 중간 노드: 위치·회전은 캐릭터 공간에서 계산해 본 로컬로 변환
  const mount = new THREE.Group();
  mount.add(group);
  bone.add(mount);

  const restP = rig.restP.get(boneKey)!;
  const restQ = rig.restQ.get(boneKey)!;
  // 본의 캐릭터 공간 스케일 (예: Mixamo 0.01)
  const boneScale = (() => {
    const s = new THREE.Vector3();
    bone.updateMatrixWorld(true);
    const inv = rig.root.matrixWorld.clone().invert();
    new THREE.Matrix4().multiplyMatrices(inv, bone.matrixWorld).decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
    return s.x || 1;
  })();

  const apply = (adj: BadgeAdjust | null, mirror: boolean) => {
    const a = adj ?? { offset: cfg.offset, rotation: cfg.rotation, size: cfg.size };
    const charPos = new THREE.Vector3(...a.offset).add(restP);
    const local = charPos.sub(restP).applyQuaternion(restQ.clone().invert()).divideScalar(boneScale);
    mount.position.copy(local);
    const e = new THREE.Euler(
      THREE.MathUtils.degToRad(a.rotation[0]),
      THREE.MathUtils.degToRad(a.rotation[1]),
      THREE.MathUtils.degToRad(a.rotation[2]),
    );
    const charQ = new THREE.Quaternion().setFromEuler(e);
    mount.quaternion.copy(restQ.clone().invert().multiply(charQ));
    const s = a.size / boneScale;
    // 캐릭터를 좌우 반전하면 로고가 뒤집히지 않도록 배지 자체는 다시 뒤집는다
    group.scale.set(mirror ? -s : s, s, s);
  };
  apply(null, false);

  return {
    object: mount,
    kind,
    apply,
    dispose() {
      mount.removeFromParent();
      tex.dispose();
      plateGeo.dispose();
      plateMat.dispose();
      faceMat.dispose();
    },
  };
}
