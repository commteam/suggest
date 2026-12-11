// 캐릭터 로딩: assets/character/<model> GLB 가 있으면 사용, 없으면 임시 휴머노이드.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterInfo } from '@shared/types';
import { assetExists, assetUrl, type CharacterConfig } from '../config';
import { buildPlaceholderCharacter } from './placeholder';
import { Rig } from './rig';

export interface LoadedCharacter {
  root: THREE.Group;
  rig: Rig;
  info: CharacterInfo;
}

const REQUIRED_MORPHS = ['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen', 'mouthFunnel', 'mouthPucker', 'mouthSmileLeft', 'mouthSmileRight', 'browInnerUp'];

export async function loadCharacter(cfg: CharacterConfig): Promise<LoadedCharacter> {
  const root = new THREE.Group();
  root.name = 'CharacterRoot';
  const warnings: string[] = [];
  let source: CharacterInfo['source'] = 'placeholder';
  let file: string | null = null;
  let model: THREE.Object3D;

  const rel = cfg.model ? `character/${cfg.model}` : null;
  if (rel && (await assetExists(rel))) {
    try {
      const gltf = await new GLTFLoader().loadAsync(assetUrl(rel));
      model = gltf.scene;
      source = 'glb';
      file = cfg.model;
    } catch (err) {
      warnings.push(`모델 로딩 실패(${cfg.model}): ${(err as Error).message}. 임시 모델을 씁니다.`);
      model = buildPlaceholderCharacter();
    }
  } else {
    model = buildPlaceholderCharacter();
  }

  // 키 맞추기: 실제 모델 높이를 autoHeight(m) 로 정규화해서 캐릭터 공간을 미터 단위로 만든다
  model.rotation.y = THREE.MathUtils.degToRad(cfg.transform.rotationY);
  root.add(model);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const h = box.max.y - box.min.y;
  if (source === 'glb' && h > 0 && isFinite(h)) {
    // autoHeight 가 0 이면 원본 크기 유지, 그 위에 transform.scale 을 곱한다
    const k = (cfg.transform.autoHeight > 0 ? cfg.transform.autoHeight / h : 1) * (cfg.transform.scale || 1);
    model.scale.multiplyScalar(k);
    model.position.y -= box.min.y * k;
  }
  model.position.add(new THREE.Vector3(...cfg.transform.offset));

  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.frustumCulled = false;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const sm = mat as THREE.MeshStandardMaterial;
      if (sm.map) sm.map.anisotropy = 8;
    }
  });

  const rig = new Rig(root, cfg.bones, cfg.morphs);
  if (rig.missingBones.length) warnings.push(`인식하지 못한 본: ${rig.missingBones.join(', ')} (character.config.json 의 bones 에 이름을 지정하세요)`);
  const morphsFound = REQUIRED_MORPHS.filter((n) => rig.hasMorph(n));
  const morphsMissing = REQUIRED_MORPHS.filter((n) => !rig.hasMorph(n));
  const hasOculus = rig.hasMorph('viseme_aa');
  if (morphsMissing.length && !hasOculus) warnings.push(`없는 블렌드셰이프: ${morphsMissing.join(', ')} (립싱크·표정이 제한됩니다)`);

  return {
    root,
    rig,
    info: {
      source,
      file,
      bonesFound: [...rig.bones.keys()],
      bonesMissing: rig.missingBones,
      morphsFound: hasOculus ? [...morphsFound, 'viseme_* (Oculus)'] : morphsFound,
      morphsMissing,
      badge: 'none',
      warnings,
    },
  };
}
