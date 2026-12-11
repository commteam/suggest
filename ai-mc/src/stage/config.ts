// character.config.json 로드 + 기본값

import type { Emotion } from '@shared/types';

export interface CharacterConfig {
  model: string | null;
  transform: { autoHeight: number; scale: number; rotationY: number; offset: [number, number, number] };
  bones: Record<string, string>;
  morphs: Record<string, string | string[]>;
  visemeTarget: 'auto' | 'arkit' | 'oculus';
  visemeMap?: Record<string, Record<string, number>>;
  emotions?: Partial<Record<Emotion, Record<string, number>>>;
  eyes: { useBones: boolean; useMorphs: boolean; maxYaw: number; maxPitch: number };
  badge: {
    image: string;
    bone: string;
    offset: [number, number, number];
    rotation: [number, number, number];
    size: number;
    metalness: number;
    roughness: number;
    rimColor: string;
  };
  pose: { armsOut: number; handHeight: number; fingerCurl: number };
  clips: { gestures: Record<string, string>; idle: string[] };
}

export const DEFAULT_CONFIG: CharacterConfig = {
  model: 'model.glb',
  transform: { autoHeight: 1.65, scale: 1, rotationY: 0, offset: [0, 0, 0] },
  bones: {},
  morphs: {},
  visemeTarget: 'auto',
  eyes: { useBones: true, useMorphs: true, maxYaw: 16, maxPitch: 10 },
  badge: {
    image: 'ci/ajou_ci.png',
    bone: 'upperChest',
    offset: [0.085, 0.075, 0.105],
    rotation: [-12, 6, 0],
    size: 0.034,
    metalness: 0.45,
    roughness: 0.28,
    rimColor: '#d4d7dd',
  },
  pose: { armsOut: 0, handHeight: 0, fingerCurl: 0.28 },
  clips: { gestures: {}, idle: [] },
};

export const ASSET_BASE = 'mcasset://assets/';

export function assetUrl(rel: string): string {
  return ASSET_BASE + rel.split('/').map(encodeURIComponent).join('/');
}

export async function assetExists(rel: string): Promise<boolean> {
  try {
    const r = await fetch(assetUrl(rel), { method: 'GET' });
    return r.ok;
  } catch {
    return false;
  }
}

export async function loadCharacterConfig(): Promise<CharacterConfig> {
  try {
    const r = await fetch(assetUrl('character/character.config.json'));
    if (!r.ok) return structuredClone(DEFAULT_CONFIG);
    const raw = (await r.json()) as Partial<CharacterConfig>;
    const d = structuredClone(DEFAULT_CONFIG);
    return {
      ...d,
      ...raw,
      transform: { ...d.transform, ...raw.transform },
      eyes: { ...d.eyes, ...raw.eyes },
      badge: { ...d.badge, ...raw.badge },
      pose: { ...d.pose, ...raw.pose },
      clips: { gestures: { ...(raw.clips?.gestures ?? {}) }, idle: [...(raw.clips?.idle ?? [])] },
      bones: { ...(raw.bones ?? {}) },
      morphs: { ...(raw.morphs ?? {}) },
    };
  } catch (err) {
    console.warn('[config] load failed, using defaults', err);
    return structuredClone(DEFAULT_CONFIG);
  }
}
