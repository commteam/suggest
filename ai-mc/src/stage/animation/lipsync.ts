// 립싱크 레이어
// - viseme 모드: TTS viseme 타임라인을 오디오 재생 시각에 맞춰 보간 (코아티큘레이션 + 감쇠 스무딩)
// - amplitude 모드: viseme 이 없는 TTS 용. 오디오 진폭/스펙트럼으로 입 모양 추정

import type { Viseme } from '@shared/types';
import { Smooth, smoothstep } from './noise';

export type MorphWeights = Record<string, number>;

/** Azure/SAPI viseme ID → ARKit 블렌드셰이프 (한국어 발음 기준으로 조정) */
export const DEFAULT_ARKIT_VISEMES: Record<number, MorphWeights> = {
  0: {},
  1: { jawOpen: 0.32, mouthStretchLeft: 0.08, mouthStretchRight: 0.08, mouthLowerDownLeft: 0.1, mouthLowerDownRight: 0.1 },
  2: { jawOpen: 0.55, mouthLowerDownLeft: 0.22, mouthLowerDownRight: 0.22, mouthUpperUpLeft: 0.06, mouthUpperUpRight: 0.06 },
  3: { jawOpen: 0.42, mouthFunnel: 0.38, mouthPucker: 0.1 },
  4: { jawOpen: 0.28, mouthStretchLeft: 0.22, mouthStretchRight: 0.22, mouthLowerDownLeft: 0.12, mouthLowerDownRight: 0.12 },
  5: { jawOpen: 0.24, mouthFunnel: 0.22, mouthPucker: 0.16 },
  6: { jawOpen: 0.13, mouthStretchLeft: 0.32, mouthStretchRight: 0.32, mouthSmileLeft: 0.12, mouthSmileRight: 0.12 },
  7: { jawOpen: 0.12, mouthPucker: 0.62, mouthFunnel: 0.22 },
  8: { jawOpen: 0.32, mouthFunnel: 0.55, mouthPucker: 0.22 },
  9: { jawOpen: 0.48, mouthFunnel: 0.18, mouthLowerDownLeft: 0.12, mouthLowerDownRight: 0.12 },
  10: { jawOpen: 0.36, mouthFunnel: 0.3, mouthPucker: 0.1 },
  11: { jawOpen: 0.48, mouthStretchLeft: 0.15, mouthStretchRight: 0.15 },
  12: { jawOpen: 0.28, mouthLowerDownLeft: 0.08, mouthLowerDownRight: 0.08 },
  13: { jawOpen: 0.15, mouthFunnel: 0.3, mouthPucker: 0.22 },
  14: { jawOpen: 0.24, mouthStretchLeft: 0.1, mouthStretchRight: 0.1, mouthUpperUpLeft: 0.08, mouthUpperUpRight: 0.08 },
  15: { jawOpen: 0.06, mouthStretchLeft: 0.3, mouthStretchRight: 0.3, mouthClose: 0.12 },
  16: { jawOpen: 0.1, mouthFunnel: 0.42, mouthPucker: 0.22, mouthShrugUpper: 0.1 },
  17: { jawOpen: 0.12, mouthStretchLeft: 0.12, mouthStretchRight: 0.12 },
  18: { jawOpen: 0.05, mouthRollLower: 0.5, mouthUpperUpLeft: 0.14, mouthUpperUpRight: 0.14 },
  19: { jawOpen: 0.12, mouthStretchLeft: 0.16, mouthStretchRight: 0.16 },
  20: { jawOpen: 0.2, mouthStretchLeft: 0.1, mouthStretchRight: 0.1 },
  21: { mouthClose: 0.55, mouthPressLeft: 0.38, mouthPressRight: 0.38, mouthRollLower: 0.1 },
};

/** Azure viseme ID → Oculus viseme (Ready Player Me / Avaturn 등) */
export const OCULUS_VISEMES: Record<number, MorphWeights> = {
  0: { viseme_sil: 1 },
  1: { viseme_aa: 0.7, viseme_E: 0.2 },
  2: { viseme_aa: 1 },
  3: { viseme_O: 0.9 },
  4: { viseme_E: 0.9 },
  5: { viseme_RR: 0.8 },
  6: { viseme_I: 0.9 },
  7: { viseme_U: 1 },
  8: { viseme_O: 1 },
  9: { viseme_aa: 0.8, viseme_U: 0.2 },
  10: { viseme_O: 0.8, viseme_I: 0.2 },
  11: { viseme_aa: 0.8, viseme_I: 0.2 },
  12: { viseme_aa: 0.4 },
  13: { viseme_RR: 1 },
  14: { viseme_nn: 0.9 },
  15: { viseme_SS: 1 },
  16: { viseme_CH: 1 },
  17: { viseme_TH: 1 },
  18: { viseme_FF: 1 },
  19: { viseme_DD: 1 },
  20: { viseme_kk: 1 },
  21: { viseme_PP: 1 },
};

export class LipsyncLayer {
  private map: Record<number, MorphWeights> = DEFAULT_ARKIT_VISEMES;
  private visemes: Viseme[] = [];
  private idx = 0;
  private mode: 'viseme' | 'amplitude' | 'off' = 'off';
  private smooth = new Map<string, Smooth>();
  private names = new Set<string>();
  private level = new Smooth(0);
  private high = new Smooth(0);

  setMapping(map: Record<number, MorphWeights>): void {
    this.map = map;
    this.names = new Set(Object.values(map).flatMap((w) => Object.keys(w)));
    for (const n of ['jawOpen', 'mouthStretchLeft', 'mouthStretchRight', 'mouthFunnel', 'mouthClose']) this.names.add(n);
  }

  start(mode: 'viseme' | 'amplitude', visemes: Viseme[]): void {
    this.mode = mode;
    this.visemes = visemes;
    this.idx = 0;
  }

  stop(): void {
    this.mode = 'off';
    this.visemes = [];
  }

  get active(): boolean {
    return this.mode !== 'off';
  }

  /**
   * @param ms 현재 오디오 재생 위치 (ms)
   * @param rms 0~1 음량, hiRatio 0~1 고역 비율 (진폭 모드/세기 보정용)
   */
  update(dt: number, ms: number, rms: number, hiRatio: number, paused: boolean): MorphWeights {
    const target: MorphWeights = {};
    const lvl = this.level.update(Math.min(1, rms * 5.5), 0.04, dt);
    const hi = this.high.update(hiRatio, 0.06, dt);

    if (this.mode === 'viseme' && this.visemes.length && !paused) {
      while (this.idx + 1 < this.visemes.length && this.visemes[this.idx + 1].t <= ms) this.idx++;
      while (this.idx > 0 && this.visemes[this.idx].t > ms) this.idx--;
      const cur = this.visemes[this.idx];
      const prev = this.visemes[this.idx - 1];
      const next = this.visemes[this.idx + 1];
      // 현재 viseme 으로 전환 (최대 70ms) + 다음 viseme 예측 혼합(코아티큘레이션)
      const segLen = next ? Math.max(20, next.t - cur.t) : 120;
      const inDur = Math.min(70, segLen * 0.6);
      const a = smoothstep((ms - cur.t) / inDur);
      const lead = next ? smoothstep((ms - (next.t - Math.min(45, segLen * 0.35))) / Math.min(45, segLen * 0.35)) * 0.35 : 0;
      const add = (w: MorphWeights | undefined, k: number) => {
        if (!w || k <= 0) return;
        for (const [n, v] of Object.entries(w)) target[n] = (target[n] ?? 0) + v * k;
      };
      add(prev ? this.map[prev.id] : undefined, 1 - a);
      add(this.map[cur.id], a * (1 - lead));
      add(next ? this.map[next.id] : undefined, lead);
      // 실제 음량으로 입 벌림 세기 보정 (viseme 은 세기 정보가 없음)
      if (rms > 0) {
        const k = 0.65 + 0.6 * lvl;
        for (const n of Object.keys(target)) if (n === 'jawOpen' || n === 'viseme_aa') target[n] *= k;
      }
    } else if (this.mode === 'amplitude' && !paused) {
      const open = Math.max(0, lvl - 0.04);
      target.jawOpen = Math.min(0.6, open * 0.75);
      target.mouthLowerDownLeft = target.mouthLowerDownRight = open * 0.2;
      target.mouthStretchLeft = target.mouthStretchRight = hi * open * 0.5;
      target.mouthFunnel = (1 - hi) * open * 0.3;
      target.mouthClose = lvl < 0.05 ? 0.1 : 0;
      if (this.names.has('viseme_aa')) {
        target.viseme_aa = open * 0.9;
        target.viseme_E = hi * open * 0.5;
        target.viseme_O = (1 - hi) * open * 0.4;
      }
    }

    const out: MorphWeights = {};
    for (const n of new Set([...this.names, ...Object.keys(target)])) {
      let s = this.smooth.get(n);
      if (!s) this.smooth.set(n, (s = new Smooth(0)));
      const tv = Math.min(1, target[n] ?? 0);
      // 열릴 때는 빠르게, 닫힐 때는 조금 천천히
      const v = s.update(tv, tv > s.value ? 0.035 : 0.06, dt);
      if (v > 0.002) out[n] = v;
    }
    return out;
  }
}
