// 渲染器、相机（全局斜俯视 / 第三人称追尾）与自适应
import * as THREE from 'three';
import { HALF, CELL } from '../../../shared/constants';
import { TILE } from '../../../shared/mapData';
import { rayBlocked } from '../../../shared/physics';
import type { ViewMode } from '../../../shared/protocol';

export class SceneManager {
  private container: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  viewMode: ViewMode = 'topdown';
  private shakeOffset = new THREE.Vector3();
  private baseFov = 50;
  private fovPunch = 0;
  private tpsInitialized = false;
  private tpsCurDist = 5.2;
  private tpsPos = new THREE.Vector3();
  private tpsLook = new THREE.Vector3();
  private tpsIdealPos = new THREE.Vector3();
  private tpsIdealLook = new THREE.Vector3();
  // 屏幕射线拾取复用对象（避免每帧 new 造成 GC 压力）
  private pickRay = new THREE.Raycaster();
  private pickNDC = new THREE.Vector2();
  private pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pickOut = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    // Retina 屏 2x DPR + MSAA + 软阴影填充量极大，1.5x 肉眼几乎无差别
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // 电影级色调映射，提升黄昏氛围质感
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x22304f);
    this.scene.fog = new THREE.Fog(0x3a4a6e, 70, 150);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);

    // 灯光
    const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x3a4a2a, 0.9);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2d8, 1.6);
    sun.position.set(18, 30, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const s = HALF + 4;
    sun.shadow.camera.left = -s;
    sun.shadow.camera.right = s;
    sun.shadow.camera.top = s;
    sun.shadow.camera.bottom = -s;
    sun.shadow.camera.far = 90;
    this.scene.add(sun);

    this.buildGround();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    // iOS PWA 启动/旋转时 innerHeight 可能滞后，visualViewport 更可靠
    window.visualViewport?.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.resize(), 300);
      setTimeout(() => this.resize(), 800);
    });
  }

  private buildGround() {
    // 程序化地面贴图：草地 + 细网格线
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#4a6b35';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(0,0,0,0.12)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(HALF * 2 / CELL, HALF * 2 / CELL);
    tex.magFilter = THREE.NearestFilter;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF * 2, HALF * 2),
      new THREE.MeshLambertMaterial({ map: tex })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // 底座边框
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(HALF * 2 + 2, 1, HALF * 2 + 2),
      new THREE.MeshLambertMaterial({ color: 0x2a3244 })
    );
    rim.position.y = -0.55;
    this.scene.add(rim);
  }

  setViewMode(mode: ViewMode) {
    this.viewMode = mode;
    this.tpsInitialized = false;
    this.tpsCurDist = 5.2;
    if (mode === 'tps') {
      this.baseFov = 62;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
      this.scene.fog = new THREE.Fog(0x3a4a6e, 52, 130);
    } else {
      this.baseFov = 50;
      this.camera.fov = this.baseFov;
      this.scene.fog = new THREE.Fog(0x3a4a6e, 70, 150);
      this.resize();
    }
  }

  /** 第三人称追尾相机更新：挂在炮塔后上方，带防穿墙拉近；瞄准线与炮管高度(y=0.72)对齐 */
  updateTpsCamera(
    x: number, z: number, yaw: number, dt: number, alive: boolean,
    tiles: Uint8Array | null = null
  ) {
    if (this.viewMode !== 'tps') return;
    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (alive) {
      const maxDist = 5.2;
      const baseHeight = 2.05;
      let targetDist = maxDist;
      if (tiles) {
        const hit = rayBlocked(tiles, x, z, yaw + Math.PI, maxDist);
        if (hit.blocked) targetDist = Math.max(1.5, hit.dist - 0.55);
      }
      // 遇墙立即拉近防穿模，离开墙面时平滑拉远
      if (!this.tpsInitialized || targetDist < this.tpsCurDist) {
        this.tpsCurDist = targetDist;
      } else {
        this.tpsCurDist += (targetDist - this.tpsCurDist) * (1 - Math.exp(-8 * dt));
      }
      const height = Math.max(1.45, baseHeight * (0.75 + 0.25 * (this.tpsCurDist / maxDist)));
      const lim = HALF + 5;
      const cx = Math.max(-lim, Math.min(lim, x - fx * this.tpsCurDist));
      const cz = Math.max(-lim, Math.min(lim, z - fz * this.tpsCurDist));
      this.tpsIdealPos.set(cx, height, cz);
      this.tpsIdealLook.set(x + fx * 14, 0.72, z + fz * 14);
    } else {
      const dist = 10.5;
      const height = 8.5;
      this.tpsIdealPos.set(x - fx * dist, height, z - fz * dist);
      this.tpsIdealLook.set(x, 0.4, z);
    }
    if (!this.tpsInitialized) {
      this.tpsPos.copy(this.tpsIdealPos);
      this.tpsLook.copy(this.tpsIdealLook);
      this.tpsInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-16 * dt);
      this.tpsPos.lerp(this.tpsIdealPos, alpha);
      this.tpsLook.lerp(this.tpsIdealLook, alpha);
    }
    this.camera.position.copy(this.tpsPos);
    this.camera.lookAt(this.tpsLook);
  }

  /** 调整相机距离让整个地图落入视野；宽高比变化时自动适应（竖屏拉高） */
  resize() {
    // PWA/安全区域下取 visualViewport 与容器(100vh)的较大值，避免底部黑边
    const vv = window.visualViewport;
    const w = Math.round(Math.max(vv?.width ?? window.innerWidth, this.container.clientWidth));
    const h = Math.round(Math.max(vv?.height ?? window.innerHeight, this.container.clientHeight));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;

    if (this.viewMode === 'tps') {
      this.camera.updateProjectionMatrix();
      return;
    }

    const tilt = (68 * Math.PI) / 180; // 与水平面夹角
    const dir = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const corners = [
      new THREE.Vector3(-HALF - 1, 0, -HALF - 1),
      new THREE.Vector3(HALF + 1, 0, -HALF - 1),
      new THREE.Vector3(-HALF - 1, 0, HALF + 1),
      new THREE.Vector3(HALF + 1, 0, HALF + 1),
    ];
    let dist = 20;
    for (; dist < 140; dist += 2) {
      this.camera.position.copy(dir.clone().multiplyScalar(dist));
      this.camera.lookAt(0, 0, 0);
      this.camera.updateMatrixWorld();
      this.camera.updateProjectionMatrix();
      let ok = true;
      for (const c of corners) {
        const p = c.clone().project(this.camera);
        if (Math.abs(p.x) > 0.96 || Math.abs(p.y) > 0.96) { ok = false; break; }
      }
      if (ok) break;
    }
    this.camera.position.add(this.shakeOffset);
  }

  addShake(amount: number) {
    this.shakeOffset.set(
      (Math.random() - 0.5) * amount,
      0,
      (Math.random() - 0.5) * amount
    );
  }

  /** 开火/命中时的轻微镜头拉近（冲击感） */
  punch(amount: number) {
    this.fovPunch = Math.min(4, this.fovPunch + amount);
  }

  render() {
    this.camera.position.add(this.shakeOffset);
    if (this.fovPunch > 0.01) {
      this.camera.fov = this.baseFov - this.fovPunch;
      this.camera.updateProjectionMatrix();
      this.fovPunch *= 0.82;
    } else if (this.camera.fov !== this.baseFov) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
      this.fovPunch = 0;
    }
    this.renderer.render(this.scene, this.camera);
    this.camera.position.sub(this.shakeOffset);
    this.shakeOffset.multiplyScalar(0.85);
    if (this.shakeOffset.lengthSq() < 0.0001) this.shakeOffset.set(0, 0, 0);
  }

  /** 屏幕 NDC → 地面交点（Y=0 平面）；返回复用对象，勿持有引用 */
  screenToGround(ndcX: number, ndcY: number): THREE.Vector3 | null {
    this.pickRay.setFromCamera(this.pickNDC.set(ndcX, ndcY), this.camera);
    return this.pickRay.ray.intersectPlane(this.pickPlane, this.pickOut) ? this.pickOut : null;
  }
}

export { TILE };