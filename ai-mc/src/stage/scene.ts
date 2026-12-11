// 렌더링: 투명 배경(누끼) 또는 크로마키, 3점 조명 + HDRI 환경맵, ACES 톤매핑, 부드러운 그림자

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { Settings } from '@shared/types';
import { assetUrl } from './config';

const FOV = 22;
/** 캐릭터 전신(약 1.65m)이 화면 높이의 이 비율을 차지 */
const FILL = 0.9;

export class StageScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
  /** 캐릭터 배치(위치·크기·반전) */
  readonly placement = new THREE.Group();
  private key: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private rim: THREE.DirectionalLight;
  private floor: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator;
  private envTex: THREE.Texture | null = null;
  private charHeight = 1.65;
  private settings: Settings | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    // 3점 조명: 키(앞 왼쪽 위), 필(앞 오른쪽, 약하게), 림(뒤쪽 윤곽)
    this.key = new THREE.DirectionalLight(0xfff1e4, 2.4);
    this.key.position.set(1.6, 3.2, 2.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.camera.left = -1.2;
    this.key.shadow.camera.right = 1.2;
    this.key.shadow.camera.top = 2.2;
    this.key.shadow.camera.bottom = -0.3;
    this.key.shadow.camera.near = 0.5;
    this.key.shadow.camera.far = 8;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 6;
    this.fill = new THREE.DirectionalLight(0xdfe8ff, 0.8);
    this.fill.position.set(-2.4, 1.6, 2.2);
    this.rim = new THREE.DirectionalLight(0xffffff, 1.6);
    this.rim.position.set(-1.0, 2.6, -2.8);
    const hemi = new THREE.HemisphereLight(0xf2f4ff, 0x3a3430, 0.35);
    for (const l of [this.key, this.fill, this.rim]) {
      this.scene.add(l);
      l.target = this.placement;
    }
    this.scene.add(hemi);

    // 바닥 그림자만 받는 투명 평면
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 48), new THREE.ShadowMaterial({ opacity: 0.28 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.placement.add(this.floor);
    this.scene.add(this.placement);

    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    void this.loadHdri();
  }

  private async loadHdri(): Promise<void> {
    try {
      const list = (await (await fetch('mcasset://list/hdri')).json()) as string[];
      const file = list.find((f) => f.toLowerCase().endsWith('.hdr'));
      if (!file) return;
      const tex = await new HDRLoader().loadAsync(assetUrl(`hdri/${file}`));
      tex.mapping = THREE.EquirectangularReflectionMapping;
      this.envTex?.dispose();
      this.envTex = this.pmrem.fromEquirectangular(tex).texture;
      tex.dispose();
      this.scene.environment = this.envTex;
      this.scene.environmentIntensity = 0.8;
    } catch (err) {
      console.warn('[scene] HDRI 로딩 실패, 기본 환경 사용', err);
    }
  }

  setCharacterHeight(h: number): void {
    this.charHeight = h;
    this.layout();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.layout();
  }

  applySettings(s: Settings): void {
    this.settings = s;
    const pr = s.quality === 'high' ? Math.min(2, window.devicePixelRatio) : s.quality === 'medium' ? 1 : 0.75;
    this.renderer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = s.quality !== 'low';
    this.key.shadow.mapSize.set(s.quality === 'high' ? 2048 : 1024, s.quality === 'high' ? 2048 : 1024);
    this.floor.visible = s.floorShadow && s.quality !== 'low';
    const bg = s.background === 'green' ? '#00b140' : s.background === 'blue' ? '#0047bb' : s.background === 'custom' ? s.customBackground : null;
    if (bg) {
      this.renderer.setClearColor(new THREE.Color(bg), 1);
      // 크로마키 배경에서는 바닥 그림자가 키잉을 방해하므로 끔
      this.floor.visible = false;
    } else this.renderer.setClearColor(0x000000, 0);
    document.body.style.background = bg ?? 'transparent';
    this.resize();
  }

  /** 카메라는 고정, 캐릭터를 화면 비율 좌표로 배치 */
  private layout(): void {
    const s = this.settings?.character ?? { x: 0, y: 0, scale: 1, mirror: false, rotationY: 0 };
    const target = this.charHeight * 0.52;
    const visibleH = this.charHeight / FILL;
    const dist = visibleH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.camera.position.set(0, target, dist);
    this.camera.lookAt(0, target, 0);
    const halfH = visibleH / 2;
    const halfW = halfH * this.camera.aspect;
    this.placement.position.set(s.x * halfW, s.y * halfH, 0);
    this.placement.scale.set(s.mirror ? -s.scale : s.scale, s.scale, s.scale);
    this.placement.rotation.y = THREE.MathUtils.degToRad(s.rotationY);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
