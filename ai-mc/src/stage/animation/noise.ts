// 1D 그래디언트(Perlin) 노이즈 + 감쇠 스프링 도우미

export class Noise1D {
  private grads: Float32Array;
  private perm: Uint16Array;

  constructor(seed = Math.random() * 1e9) {
    let s = Math.floor(seed) % 2147483647 || 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    this.grads = new Float32Array(256).map(() => rnd() * 2 - 1);
    this.perm = new Uint16Array(512);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  /** 대략 -1 ~ 1 */
  get(x: number): number {
    const i = Math.floor(x);
    const f = x - i;
    const g0 = this.grads[this.perm[i & 255]];
    const g1 = this.grads[this.perm[(i + 1) & 255]];
    const u = f * f * f * (f * (f * 6 - 15) + 10);
    return 2 * (g0 * f * (1 - u) + g1 * (f - 1) * u);
  }

  /** 여러 옥타브 */
  fbm(x: number, octaves = 2): number {
    let v = 0;
    let a = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      v += a * this.get(x * 2 ** o + o * 17.3);
      norm += a;
      a *= 0.5;
    }
    return v / norm;
  }
}

/** 임계 감쇠 스프링으로 target 을 따라간다 (smoothTime 초) */
export class Smooth {
  value: number;
  private vel = 0;
  constructor(initial = 0) {
    this.value = initial;
  }
  update(target: number, smoothTime: number, dt: number): number {
    const st = Math.max(1e-4, smoothTime);
    const omega = 2 / st;
    const x = omega * dt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = this.value - target;
    const temp = (this.vel + omega * change) * dt;
    this.vel = (this.vel - omega * temp) * exp;
    this.value = target + (change + temp) * exp;
    return this.value;
  }
  set(v: number): void {
    this.value = v;
    this.vel = 0;
  }
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smoothstep = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
export const smootherstep = (x: number) => {
  const t = clamp01(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
