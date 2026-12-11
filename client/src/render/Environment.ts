// 场景环境：黄昏天空穹顶、飘动云层、外围大地、树木岩石、边界围墙
import * as THREE from 'three';
import { HALF } from '../../../shared/constants';

export class Environment {
  private clouds: THREE.Mesh[] = [];
  private cloudSpeed: number[] = [];

  constructor(private scene: THREE.Scene) {
    this.buildSky();
    this.buildOuterGround();
    this.buildTreesAndRocks();
    this.buildBoundary();
    this.buildClouds();
  }

  /** 黄昏渐变天空穹顶（不受雾影响） */
  private buildSky() {
    const cv = document.createElement('canvas');
    cv.width = 4;
    cv.height = 256;
    const g = cv.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#141b33'); // 天顶深蓝
    grad.addColorStop(0.55, '#2c3a63'); // 中空靛蓝
    grad.addColorStop(0.8, '#7a5a7e'); // 过渡紫
    grad.addColorStop(1, '#e8845c'); // 地平线暖橙
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(cv);
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(160, 24, 16),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(sky);

    // 太阳 disc
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(9, 24),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false })
    );
    sun.position.set(-60, 26, -130);
    sun.lookAt(0, 0, 0);
    this.scene.add(sun);
  }

  /** 地图外围的大地（延伸视野，避免"悬浮小岛"感） */
  private buildOuterGround() {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(150, 48),
      new THREE.MeshLambertMaterial({ color: 0x2e4426 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.62;
    this.scene.add(ground);
  }

  /** 外围 Low-Poly 树木与岩石（InstancedMesh 合批） */
  private buildTreesAndRocks() {
    const treeCount = 46;
    const trunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.25, 0.35, 1.6, 6),
      new THREE.MeshLambertMaterial({ color: 0x6b4a2f }),
      treeCount
    );
    const crown = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.6, 3.4, 7),
      new THREE.MeshLambertMaterial({ color: 0x2f6b34 }),
      treeCount
    );
    const rockCount = 22;
    const rocks = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.9, 0),
      new THREE.MeshLambertMaterial({ color: 0x7d8590 }),
      rockCount
    );
    const dummy = new THREE.Object3D();
    const ring = (min: number, max: number) => {
      // 在地图外的环形区域随机取点
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = min + Math.random() * (max - min);
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        if (Math.abs(x) < HALF + 3 && Math.abs(z) < HALF + 3) continue;
        return { x, z };
      }
      return null;
    };
    let placed = 0;
    for (let i = 0; i < treeCount; i++) {
      const p = ring(HALF + 5, HALF + 45);
      if (!p) continue;
      const s = 0.8 + Math.random() * 0.9;
      dummy.position.set(p.x, 0.2, p.z);
      dummy.scale.setScalar(s);
      dummy.rotation.y = Math.random() * Math.PI;
      dummy.updateMatrix();
      trunk.setMatrixAt(placed, dummy.matrix);
      dummy.position.y = 2.4 * s;
      dummy.updateMatrix();
      crown.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    trunk.count = crown.count = placed;
    trunk.instanceMatrix.needsUpdate = true;
    crown.instanceMatrix.needsUpdate = true;
    this.scene.add(trunk, crown);

    let rp = 0;
    for (let i = 0; i < rockCount; i++) {
      const p = ring(HALF + 3, HALF + 35);
      if (!p) continue;
      dummy.position.set(p.x, 0, p.z);
      dummy.scale.set(0.5 + Math.random(), 0.4 + Math.random() * 0.5, 0.5 + Math.random());
      dummy.rotation.set(Math.random(), Math.random() * Math.PI, Math.random());
      dummy.updateMatrix();
      rocks.setMatrixAt(rp++, dummy.matrix);
    }
    rocks.count = rp;
    rocks.instanceMatrix.needsUpdate = true;
    this.scene.add(rocks);
  }

  /** 地图边界矮墙（混凝土 + 黄黑警示条） */
  private buildBoundary() {
    const len = HALF * 2 + 1.6;
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x8a8f99 });
    const stripeMat = new THREE.MeshLambertMaterial({ color: 0xd9a520 });
    const geo = new THREE.BoxGeometry(len, 0.9, 0.8);
    const stripeGeo = new THREE.BoxGeometry(len, 0.18, 0.84);
    for (const [x, z, ry] of [
      [0, -HALF - 0.8, 0],
      [0, HALF + 0.8, 0],
      [-HALF - 0.8, 0, Math.PI / 2],
      [HALF + 0.8, 0, Math.PI / 2],
    ] as Array<[number, number, number]>) {
      const wall = new THREE.Mesh(geo, wallMat);
      wall.position.set(x, 0.45, z);
      wall.rotation.y = ry;
      wall.castShadow = true;
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(x, 0.95, z);
      stripe.rotation.y = ry;
      this.scene.add(wall, stripe);
    }
  }

  /** 高空飘动的 Low-Poly 云 */
  private buildClouds() {
    const mat = new THREE.MeshLambertMaterial({
      color: 0xf3e9dd, transparent: true, opacity: 0.85, fog: false,
    });
    for (let i = 0; i < 8; i++) {
      const cloud = new THREE.Mesh(new THREE.IcosahedronGeometry(3 + Math.random() * 3, 1), mat);
      cloud.position.set(
        (Math.random() - 0.5) * 180,
        26 + Math.random() * 14,
        (Math.random() - 0.5) * 180
      );
      cloud.scale.y = 0.35;
      this.scene.add(cloud);
      this.clouds.push(cloud);
      this.cloudSpeed.push(0.6 + Math.random() * 0.8);
    }
  }

  update(dt: number) {
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.position.x += this.cloudSpeed[i] * dt;
      if (c.position.x > 110) c.position.x = -110;
    }
  }
}