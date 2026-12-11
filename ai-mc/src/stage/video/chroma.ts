// 크로마키(그린스크린 누끼) 계산. GLSL 셰이더와 같은 식을 TS 로도 두어 단위 테스트한다.
//  1) RGB → CbCr 평면에서 키 색상과의 거리 (밝기와 무관하게 색만 비교 → 그림자 진 녹색도 잘 지워짐)
//  2) 3×3 평균 거리로 가장자리 노이즈 완화
//  3) similarity(허용 범위) 이하는 투명, smoothness 구간에서 부드럽게
//  4) despill: 키 색에 가까운 가장자리일수록 채도를 빼서 녹색 번짐 제거

export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x00b140;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** BT.601 기반 CbCr (0~1). 반환 순서는 [Cr, Cb] */
export function chromaCC(c: RGB): [number, number] {
  const cr = c[0] * 0.439216 + c[1] * -0.398942 + c[2] * -0.040274 + 0.501961;
  const cb = c[0] * -0.100644 + c[1] * -0.338572 + c[2] * 0.439216 + 0.501961;
  return [cr, cb];
}

export function chromaDistance(c: RGB, key: RGB): number {
  const a = chromaCC(c);
  const b = chromaCC(key);
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export interface ChromaParams {
  key: RGB;
  similarity: number;
  smoothness: number;
  spill: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** 한 픽셀(주변 평균 거리 dist 를 이미 안다고 가정)의 결과 색·알파 */
export function keyPixel(c: RGB, dist: number, p: ChromaParams): { rgb: RGB; alpha: number } {
  const base = dist - p.similarity;
  const alpha = Math.pow(clamp01(base / Math.max(p.smoothness, 1e-4)), 1.5);
  const spillVal = Math.pow(clamp01(base / Math.max(p.spill, 1e-4)), 1.5);
  const desat = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const rgb: RGB = [desat + (c[0] - desat) * spillVal, desat + (c[1] - desat) * spillVal, desat + (c[2] - desat) * spillVal];
  return { rgb, alpha };
}

export const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
uniform vec4 uRect; // 중심 x,y / 반폭, 반높이 (NDC)
uniform bool uMirror;
out vec2 vUv;
void main() {
  vec2 uv = aPos * 0.5 + 0.5;
  vUv = vec2(uMirror ? 1.0 - uv.x : uv.x, 1.0 - uv.y);
  gl_Position = vec4(uRect.xy + aPos * uRect.zw, 0.0, 1.0);
}`;

export const FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uAlpha;
uniform bool uChroma;
uniform vec2 uKeyCC;
uniform float uSimilarity;
uniform float uSmoothness;
uniform float uSpill;

vec2 cc(vec3 c) {
  return vec2(
    c.r * 0.439216 + c.g * -0.398942 + c.b * -0.040274 + 0.501961,
    c.r * -0.100644 + c.g * -0.338572 + c.b * 0.439216 + 0.501961);
}
float dist(vec2 uv) { return distance(cc(texture(uTex, uv).rgb), uKeyCC); }

void main() {
  vec4 c = texture(uTex, vUv);
  vec3 rgb = c.rgb;
  float a = c.a;
  if (uChroma) {
    float d = 0.0;
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) d += dist(vUv + vec2(float(x), float(y)) * uTexel);
    d /= 9.0;
    float base = d - uSimilarity;
    float mask = pow(clamp(base / max(uSmoothness, 1e-4), 0.0, 1.0), 1.5);
    float spillVal = pow(clamp(base / max(uSpill, 1e-4), 0.0, 1.0), 1.5);
    float desat = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = mix(vec3(desat), rgb, spillVal);
    a *= mask;
  }
  a *= uAlpha;
  outColor = vec4(rgb * a, a); // premultiplied alpha (투명 창 합성용)
}`;
