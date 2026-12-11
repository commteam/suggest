// WebGL2 합성기: 대기/스트림/발화 영상 레이어를 크로스페이드하고 크로마키로 배경을 투명하게 만든다.

import type { ChromaKeySettings, Settings } from '@shared/types';
import { chromaCC, FRAG, hexToRgb, VERT } from './chroma';

export interface DrawLayer {
  source: HTMLVideoElement;
  alpha: number;
  chroma: boolean;
}

export class Compositor {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex = new Map<HTMLVideoElement, WebGLTexture>();
  private u: Record<string, WebGLUniformLocation | null> = {};
  private clear: [number, number, number, number] = [0, 0, 0, 0];

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 를 사용할 수 없습니다 (그래픽 드라이버 확인).');
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('셰이더 오류: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('셰이더 링크 오류: ' + gl.getProgramInfoLog(p));
    this.prog = p;
    for (const n of ['uRect', 'uMirror', 'uTex', 'uTexel', 'uAlpha', 'uChroma', 'uKeyCC', 'uSimilarity', 'uSmoothness', 'uSpill']) this.u[n] = gl.getUniformLocation(p, n);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  setBackground(s: Settings): void {
    const bg = s.background === 'green' ? '#00b140' : s.background === 'blue' ? '#0047bb' : s.background === 'custom' ? s.customBackground : null;
    if (bg) {
      const [r, g, b] = hexToRgb(bg);
      this.clear = [r, g, b, 1];
    } else this.clear = [0, 0, 0, 0];
    document.body.style.background = bg ?? 'transparent';
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private texture(v: HTMLVideoElement): WebGLTexture {
    const gl = this.gl;
    let t = this.tex.get(v);
    if (!t) {
      t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.tex.set(v, t);
    }
    return t;
  }

  forget(v: HTMLVideoElement): void {
    const t = this.tex.get(v);
    if (t) this.gl.deleteTexture(t);
    this.tex.delete(v);
  }

  draw(layers: DrawLayer[], fit: Settings['video']['fit'], chroma: ChromaKeySettings, mirror: boolean): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(...this.clear);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    const key = chromaCC(hexToRgb(chroma.color));
    gl.uniform2f(this.u['uKeyCC'], key[0], key[1]);
    gl.uniform1f(this.u['uSimilarity'], chroma.similarity);
    gl.uniform1f(this.u['uSmoothness'], chroma.smoothness);
    gl.uniform1f(this.u['uSpill'], chroma.spill);
    gl.uniform1i(this.u['uMirror'], mirror ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.u['uTex'], 0);
    for (const l of layers) {
      const v = l.source;
      if (l.alpha <= 0.001 || v.readyState < 2 || !v.videoWidth) continue;
      gl.bindTexture(gl.TEXTURE_2D, this.texture(v));
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
      } catch {
        continue;
      }
      // 화면 높이 기준으로 맞추고 영상 비율 유지
      const aspect = v.videoWidth / v.videoHeight;
      const halfH = fit.scale;
      const halfW = (halfH * aspect * this.canvas.height) / this.canvas.width;
      gl.uniform4f(this.u['uRect'], fit.x, fit.y, halfW, halfH);
      gl.uniform2f(this.u['uTexel'], 1 / v.videoWidth, 1 / v.videoHeight);
      gl.uniform1f(this.u['uAlpha'], l.alpha);
      gl.uniform1i(this.u['uChroma'], l.chroma ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
}
