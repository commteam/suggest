// 표정 레이어: 감정 프리셋 + 말하는 중 미세 표정(강조어에서 눈썹, 문장 끝 미소)

import type { Emotion } from '@shared/types';
import { Smooth } from './noise';
import type { MorphWeights } from './lipsync';

export const DEFAULT_EMOTIONS: Record<Emotion, MorphWeights> = {
  neutral: { mouthSmileLeft: 0.2, mouthSmileRight: 0.2, cheekSquintLeft: 0.06, cheekSquintRight: 0.06 },
  bright: {
    mouthSmileLeft: 0.55,
    mouthSmileRight: 0.55,
    cheekSquintLeft: 0.3,
    cheekSquintRight: 0.3,
    eyeSquintLeft: 0.15,
    eyeSquintRight: 0.15,
    browInnerUp: 0.12,
    browOuterUpLeft: 0.1,
    browOuterUpRight: 0.1,
  },
  serious: { mouthSmileLeft: 0.02, mouthSmileRight: 0.02, browDownLeft: 0.12, browDownRight: 0.12, mouthPressLeft: 0.1, mouthPressRight: 0.1 },
  grateful: {
    mouthSmileLeft: 0.4,
    mouthSmileRight: 0.4,
    browInnerUp: 0.28,
    eyeSquintLeft: 0.2,
    eyeSquintRight: 0.2,
    cheekSquintLeft: 0.18,
    cheekSquintRight: 0.18,
  },
  surprised: {
    browInnerUp: 0.55,
    browOuterUpLeft: 0.45,
    browOuterUpRight: 0.45,
    eyeWideLeft: 0.4,
    eyeWideRight: 0.4,
    jawOpen: 0.08,
    mouthSmileLeft: 0.15,
    mouthSmileRight: 0.15,
  },
};

interface Pulse {
  weights: MorphWeights;
  start: number;
  attack: number;
  hold: number;
  release: number;
}

export class ExpressionLayer {
  private presets: Record<Emotion, MorphWeights> = DEFAULT_EMOTIONS;
  private emotion: Emotion = 'neutral';
  private values = new Map<string, Smooth>();
  private pulses: Pulse[] = [];
  private t = 0;
  speaking = false;

  setPresets(p: Partial<Record<Emotion, MorphWeights>>): void {
    this.presets = { ...DEFAULT_EMOTIONS, ...p };
  }

  setEmotion(e: Emotion): void {
    this.emotion = e;
  }

  getEmotion(): Emotion {
    return this.emotion;
  }

  /** 강조어: 눈썹을 살짝 올리고 내림 */
  emphasis(strength = 1): void {
    this.pulse({ browInnerUp: 0.22 * strength, browOuterUpLeft: 0.18 * strength, browOuterUpRight: 0.18 * strength }, 0.12, 0.18, 0.35);
  }

  /** 문장 끝 미소 */
  sentenceEndSmile(): void {
    if (this.emotion === 'serious') return;
    this.pulse({ mouthSmileLeft: 0.2, mouthSmileRight: 0.2, cheekSquintLeft: 0.12, cheekSquintRight: 0.12 }, 0.25, 0.7, 0.8);
  }

  pulse(weights: MorphWeights, attack: number, hold: number, release: number): void {
    this.pulses.push({ weights, start: this.t, attack, hold, release });
  }

  update(dt: number): MorphWeights {
    this.t += dt;
    const target: MorphWeights = { ...this.presets[this.emotion] };
    // 말하는 동안에는 입 주변 표정을 줄여 립싱크와 충돌하지 않게
    if (this.speaking) {
      for (const k of ['mouthSmileLeft', 'mouthSmileRight', 'mouthPressLeft', 'mouthPressRight', 'jawOpen'])
        if (target[k]) target[k] *= 0.55;
    }
    this.pulses = this.pulses.filter((p) => this.t - p.start < p.attack + p.hold + p.release);
    for (const p of this.pulses) {
      const e = this.t - p.start;
      const k = e < p.attack ? e / p.attack : e < p.attack + p.hold ? 1 : 1 - (e - p.attack - p.hold) / p.release;
      for (const [n, v] of Object.entries(p.weights)) target[n] = (target[n] ?? 0) + v * Math.max(0, k);
    }
    const out: MorphWeights = {};
    for (const n of new Set([...this.values.keys(), ...Object.keys(target)])) {
      let s = this.values.get(n);
      if (!s) this.values.set(n, (s = new Smooth(0)));
      const v = s.update(target[n] ?? 0, 0.22, dt);
      if (v > 0.002) out[n] = v;
    }
    return out;
  }
}
