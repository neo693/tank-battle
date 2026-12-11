// 粒子特效对象池：炮口火焰、爆炸火球、砖墙碎片 + 震屏
import * as THREE from 'three';
import { CELL, HALF } from '../../../shared/constants';
import { worldToCell } from '../../../shared/physics';

interface Particle {
  mesh: THREE.Mesh;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  gravity: number;
}

const POOL_SIZE = 220;

interface TrackMark {
  mesh: THREE.Mesh;
  life: number;
}

export class Effects {
  private pool: Particle[] = [];
  private free: Particle[] = [];
  private geo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  private tracks: TrackMark[] = [];
  private trackFree: TrackMark[] = [];

  constructor(private scene: THREE.Scene) {
    // 履带印对象池：小而淡的贴地四边形，快速渐隐
    const trackGeo = new THREE.PlaneGeometry(0.7, 0.85);
    for (let i = 0; i < 70; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x24301c, transparent: true, opacity: 0, depthWrite: false,
      });
      const mesh = new THREE.Mesh(trackGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.02;
      mesh.visible = false;
      scene.add(mesh);
      const t: TrackMark = { mesh, life: 0 };
      this.tracks.push(t);
      this.trackFree.push(t);
    }
    for (let i = 0; i < POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      const p: Particle = { mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, gravity: 0 };
      this.pool.push(p);
      this.free.push(p);
    }
  }

  private spawn(
    x: number, y: number, z: number,
    color: number, speed: number, life: number,
    upBias: number, gravity: number, scale = 1
  ) {
    const p = this.free.pop();
    if (!p) return;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.setScalar(scale * (0.7 + Math.random() * 0.6));
    const mat = p.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 1;
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.4 + Math.random() * 0.6);
    p.vx = Math.cos(a) * s;
    p.vz = Math.sin(a) * s;
    p.vy = upBias * (0.5 + Math.random());
    p.gravity = gravity;
    p.life = p.maxLife = life * (0.7 + Math.random() * 0.6);
  }

  muzzle(x: number, z: number, dir: number) {
    const fx = Math.sin(dir);
    const fz = -Math.cos(dir);
    for (let i = 0; i < 5; i++) {
      this.spawn(x + fx * 0.3, 0.7, z + fz * 0.3, i % 2 ? 0xffd24a : 0xff8c3a, 3, 0.15, 0.5, 0, 0.8);
    }
  }

  explosion(x: number, z: number) {
    for (let i = 0; i < 16; i++) {
      this.spawn(x, 0.5, z, i % 3 ? 0xff6a2a : 0xffd24a, 6, 0.5, 4, -9);
    }
    for (let i = 0; i < 8; i++) {
      this.spawn(x, 0.8, z, 0x444444, 2.5, 0.9, 3, 1.5, 1.4);
    }
  }

  wallDebris(cellIdx: number) {
    const c = cellIdx % 20;
    const r = (cellIdx / 20) | 0;
    const x = c * CELL + CELL / 2 - HALF;
    const z = r * CELL + CELL / 2 - HALF;
    for (let i = 0; i < 10; i++) {
      this.spawn(x, 0.6, z, i % 2 ? 0xb5533c : 0x8a3f2e, 4, 0.5, 3.5, -10, 0.9);
    }
  }

  sparkHit(x: number, z: number) {
    for (let i = 0; i < 6; i++) {
      this.spawn(x, 0.6, z, 0xfff2a8, 5, 0.2, 2, -8, 0.6);
    }
  }

  pickupBurst(x: number, z: number, color: number) {
    for (let i = 0; i < 8; i++) {
      this.spawn(x, 0.7, z, color, 3, 0.4, 3, -4, 0.7);
    }
  }

  /** 坦克驶过留下渐隐履带印 */
  spawnTrack(x: number, z: number, hull: number) {
    const t = this.trackFree.pop();
    if (!t) return;
    t.mesh.visible = true;
    t.mesh.position.set(x, 0.02, z);
    t.mesh.rotation.z = -hull;
    (t.mesh.material as THREE.MeshBasicMaterial).opacity = 0.3;
    // 寿命 ≈ 车长（~1.4 单位）的可见时长，痕迹不拖尾
    t.life = 0.35;
  }

  update(dt: number) {
    // 履带印渐隐
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      const t = this.tracks[i];
      if (t.life <= 0) continue;
      t.life -= dt;
      const mat = t.mesh.material as THREE.MeshBasicMaterial;
      if (t.life <= 0) {
        t.mesh.visible = false;
        mat.opacity = 0;
        this.trackFree.push(t);
      } else {
        mat.opacity = 0.3 * Math.min(1, t.life / 0.15);
      }
    }
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        this.free.push(p);
        continue;
      }
      p.vy += p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.mesh.position.y < 0.05) {
        p.mesh.position.y = 0.05;
        p.vy = Math.abs(p.vy) * 0.3;
      }
      p.mesh.rotation.x += dt * 5;
      p.mesh.rotation.y += dt * 7;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, p.life / (p.maxLife * 0.4));
    }
  }
}

export { worldToCell };