// 대기(Idle) 레이어: 눈 깜빡임, 호흡, 미세 흔들림, 체중 이동(짝다리), 시선 이동.
// 모든 동작은 무작위 간격 + 노이즈로 만들어 반복 패턴이 보이지 않게 한다.

import { Noise1D, Smooth, rand } from './noise';

export interface IdleOutput {
  blink: number;
  /** 0 ~ 1 (들숨 최대 1) */
  breath: number;
  /** 캐릭터 공간 회전(도) 덧셈 값 */
  rot: Record<string, [number, number, number]>;
  hipsOffset: [number, number, number];
  /** 시선 (도): +yaw = 캐릭터 왼쪽, +pitch = 아래 */
  eyeYaw: number;
  eyePitch: number;
  fingerNoise: { left: number; right: number };
}

export class IdleLayer {
  private n = Array.from({ length: 12 }, () => new Noise1D());
  private t = 0;

  // 깜빡임
  private nextBlink = rand(1.5, 4);
  private blinkStart = -10;
  private blinkDur = 0.15;
  private pendingDouble = false;

  // 호흡
  private breathPhase = Math.random() * Math.PI * 2;
  private breathPeriod = rand(4.2, 5.0);
  private inhaleBoost = new Smooth(0);
  private inhaleUntil = 0;

  // 체중 이동
  private weightTarget = Math.random() < 0.5 ? -1 : 1;
  private weight = new Smooth(0);
  private nextWeightShift = rand(6, 14);

  // 시선
  private gazeTarget = { yaw: 0, pitch: 0 };
  private eyeYaw = new Smooth(0);
  private eyePitch = new Smooth(0);
  private headYaw = new Smooth(0);
  private headPitch = new Smooth(0);
  private nextSaccade = rand(0.6, 2);
  private nextGlance = rand(5, 10);
  private glanceUntil = 0;

  /** 말하는 중이면 동작을 조금 줄이고 관객을 더 본다 */
  speaking = false;

  /** 문장 사이 쉼에서 숨을 들이쉰다 */
  inhale(durationS = 0.55): void {
    this.inhaleUntil = this.t + durationS;
  }

  /** 시선이 크게 움직일 때 깜빡임을 동반 */
  private triggerBlink(): void {
    if (this.t - this.blinkStart > 0.4) {
      this.blinkStart = this.t;
      this.blinkDur = rand(0.12, 0.18);
    }
  }

  update(dt: number): IdleOutput {
    this.t += dt;
    const t = this.t;
    const sp = this.speaking;

    // ----- 깜빡임: 감기 40%, 뜨기 60% 비대칭 곡선
    if (t >= this.nextBlink) {
      this.blinkStart = t;
      this.blinkDur = rand(0.12, 0.18);
      if (this.pendingDouble) {
        this.pendingDouble = false;
        this.nextBlink = t + (sp ? rand(2, 4.5) : rand(2.2, 6));
      } else if (Math.random() < 0.18) {
        this.pendingDouble = true;
        this.nextBlink = t + this.blinkDur + rand(0.08, 0.16);
      } else this.nextBlink = t + (sp ? rand(2, 4.5) : rand(2.2, 6));
    }
    let blink = 0;
    const bt = (t - this.blinkStart) / this.blinkDur;
    if (bt >= 0 && bt <= 1) blink = bt < 0.4 ? Math.sin((bt / 0.4) * (Math.PI / 2)) : Math.cos(((bt - 0.4) / 0.6) * (Math.PI / 2));

    // ----- 호흡
    this.breathPhase += (dt * Math.PI * 2) / (sp ? this.breathPeriod * 1.25 : this.breathPeriod);
    if (this.breathPhase > Math.PI * 2) {
      this.breathPhase -= Math.PI * 2;
      this.breathPeriod = rand(4.0, 5.2);
    }
    const base = 0.5 - 0.5 * Math.cos(this.breathPhase);
    const boost = this.inhaleBoost.update(t < this.inhaleUntil ? 1 : 0, 0.25, dt);
    const breath = Math.min(1, (sp ? base * 0.45 : base) + boost * 0.7);

    // ----- 체중 이동 (10~20초마다 짝다리 방향 변경)
    if (t >= this.nextWeightShift) {
      const r = Math.random();
      this.weightTarget = r < 0.2 ? 0 : this.weightTarget === 0 ? (Math.random() < 0.5 ? -1 : 1) : -this.weightTarget;
      this.nextWeightShift = t + rand(10, 20);
    }
    const w = this.weight.update(this.weightTarget * (sp ? 0.6 : 1), 1.4, dt);

    // ----- 미세 흔들림 (느린 노이즈)
    const amp = sp ? 0.7 : 1;
    const f = (i: number, freq: number) => this.n[i].fbm(t * freq, 2);
    const swayX = f(0, 0.11) * amp;
    const swayZ = f(1, 0.09) * amp;
    const twist = f(2, 0.07) * amp;
    const headN1 = f(3, 0.17);
    const headN2 = f(4, 0.13);

    // ----- 시선: 짧은 도약 안구 운동(saccade) + 가끔 객석 둘러보기, 머리는 천천히 따라감
    if (t >= this.nextSaccade) {
      const big = t < this.glanceUntil;
      const cx = big ? this.gazeTarget.yaw : 0;
      this.gazeTarget = {
        yaw: big ? cx + rand(-2, 2) : rand(-3.5, 3.5),
        pitch: big ? this.gazeTarget.pitch : rand(-1.5, 2.5),
      };
      this.nextSaccade = t + (sp ? rand(0.5, 1.8) : rand(0.4, 2.6));
    }
    if (t >= this.nextGlance) {
      const yaw = (Math.random() < 0.5 ? -1 : 1) * rand(sp ? 6 : 7, sp ? 12 : 14);
      this.gazeTarget = { yaw, pitch: rand(-1, 3) };
      this.glanceUntil = t + rand(1.2, 3.0);
      this.nextGlance = t + (sp ? rand(4, 8) : rand(6, 14));
      this.nextSaccade = this.glanceUntil;
      if (Math.abs(yaw) > 8 && Math.random() < 0.6) this.triggerBlink();
    }
    if (t >= this.glanceUntil && this.glanceUntil > 0 && Math.abs(this.gazeTarget.yaw) > 5) {
      this.gazeTarget = { yaw: rand(-2, 2), pitch: rand(-1, 2) };
      this.glanceUntil = 0;
    }
    const eyeYaw = this.eyeYaw.update(this.gazeTarget.yaw, 0.03, dt);
    const eyePitch = this.eyePitch.update(this.gazeTarget.pitch, 0.03, dt);
    const headYaw = this.headYaw.update(this.gazeTarget.yaw * 0.55, 0.55, dt);
    const headPitch = this.headPitch.update(this.gazeTarget.pitch * 0.35, 0.6, dt);

    const rot: IdleOutput['rot'] = {
      hips: [0, twist * 1.2, 2.6 * w + swayZ * 0.6],
      spine: [swayX * 0.5 - breath * 0.4, twist * -0.5, -1.5 * w + swayZ * 0.5],
      chest: [-breath * 0.8 + swayX * 0.4, twist * -0.4, -0.8 * w],
      upperChest: [-breath * 1.3, 0, -0.3 * w],
      leftShoulder: [0, 0, breath * 1.6],
      rightShoulder: [0, 0, -breath * 1.6],
      neck: [headPitch * 0.4 + headN1 * 0.6, headYaw * 0.4, 0.3 * w + headN2 * 0.6],
      head: [headPitch * 0.6 + headN2 * 1.0 + breath * 0.5, headYaw * 0.6 + headN1 * 1.2, 0.5 * w + headN1 * 0.8],
    };
    return {
      blink,
      breath,
      rot,
      hipsOffset: [0.024 * w + swayZ * 0.004, -0.005 * Math.abs(w), swayX * 0.004],
      eyeYaw: eyeYaw - headYaw,
      eyePitch: eyePitch - headPitch,
      fingerNoise: { left: f(5, 0.25) * 0.06, right: f(6, 0.23) * 0.06 },
    };
  }
}
