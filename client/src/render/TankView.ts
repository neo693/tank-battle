// 3D 坦克（程序化 Low-Poly 模型）：车体 + 炮塔独立旋转、负重轮、
// 后坐力、受击闪白、护盾闪烁、悬挂颠簸
import * as THREE from 'three';
import type { RenderTank } from '../core/types';

export const TEAM_COLORS = [0x4a90d9, 0xd9534a, 0x5cb85c, 0xf0ad4e, 0x9b59b6, 0x1abc9c];

const TRACK_MAT = new THREE.MeshLambertMaterial({ color: 0x2e2e33 });
const WHEEL_MAT = new THREE.MeshLambertMaterial({ color: 0x45454d });

export class TankView {
  group = new THREE.Group();
  private hullGroup = new THREE.Group();
  private turretGroup = new THREE.Group();
  private barrelGroup = new THREE.Group();
  private hullMat: THREE.MeshLambertMaterial;
  private turretMat: THREE.MeshLambertMaterial;
  private shield: THREE.Mesh;
  private recoil = 0;
  private flashT = 0;
  private bobT = 0;
  private prevX: number;
  private prevZ: number;

  constructor(color: number) {
    this.prevX = 0;
    this.prevZ = 0;
    this.hullMat = new THREE.MeshLambertMaterial({ color });
    this.turretMat = new THREE.MeshLambertMaterial({ color });

    // ---- 车体（默认正面朝 -Z）----
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.34, 1.5), this.hullMat);
    lower.position.y = 0.3;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.28, 0.95), this.hullMat);
    upper.position.set(0, 0.56, 0.1);
    // 倾斜前装甲
    const slope = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.3, 0.12), this.hullMat);
    slope.position.set(0, 0.52, -0.5);
    slope.rotation.x = 0.5;
    // 车尾散热格栅
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.3), WHEEL_MAT);
    grille.position.set(0, 0.5, 0.55);
    this.hullGroup.add(lower, upper, slope, grille);

    // 履带 + 负重轮
    const trackGeo = new THREE.BoxGeometry(0.3, 0.42, 1.66);
    const wheelGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.34, 10);
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(trackGeo, TRACK_MAT);
      track.position.set(side * 0.62, 0.27, 0);
      track.castShadow = true;
      this.hullGroup.add(track);
      for (let i = 0; i < 4; i++) {
        const wheel = new THREE.Mesh(wheelGeo, WHEEL_MAT);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * 0.62, 0.17, -0.55 + i * 0.37);
        this.hullGroup.add(wheel);
      }
    }
    for (const m of [lower, upper, slope]) m.castShadow = true;

    // ---- 炮塔 ----
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.26, 14), this.turretMat);
    base.position.y = 0.66;
    base.castShadow = true;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.33, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      this.turretMat
    );
    dome.position.y = 0.79;
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 10), WHEEL_MAT);
    hatch.position.set(0.12, 0.98, 0.1);
    this.turretGroup.add(base, dome, hatch);

    // 炮管组（后坐力动画整体后移）
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.95, 10), this.turretMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.72, -0.72);
    barrel.castShadow = true;
    const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 10), WHEEL_MAT);
    brake.rotation.x = Math.PI / 2;
    brake.position.set(0, 0.72, -1.15);
    this.barrelGroup.add(barrel, brake);
    this.barrelGroup.name = 'barrel';
    this.turretGroup.add(this.barrelGroup);

    this.group.add(this.hullGroup);
    this.group.add(this.turretGroup);

    // 护盾罩
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(1.05, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0x66ccff, transparent: true, opacity: 0.3, depthWrite: false,
      })
    );
    this.shield.position.y = 0.5;
    this.shield.visible = false;
    this.group.add(this.shield);
  }

  setColor(color: number) {
    this.hullMat.color.setHex(color);
    this.turretMat.color.setHex(color);
  }

  flash() {
    this.flashT = 0.15;
  }

  kickRecoil() {
    this.recoil = 0.22;
  }

  /** vis：full 正常 / ghost 草丛中移动开火的虚影 / stealth 草丛静止完全隐身 */
  update(t: RenderTank, dt: number, time: number, vis: 'full' | 'ghost' | 'stealth' = 'full') {
    this.group.visible = t.alive && vis !== 'stealth';
    if (!t.alive || vis === 'stealth') {
      this.shield.visible = false;
      return;
    }
    this.group.position.set(t.x, 0, t.z);
    // 角度约定：模型正面 -Z，rotation.y = -hull
    this.hullGroup.rotation.y = -t.hull;
    this.turretGroup.rotation.y = -t.turret;

    // 悬挂颠簸：移动时车体轻微起伏
    const moved = Math.hypot(t.x - this.prevX, t.z - this.prevZ);
    this.prevX = t.x;
    this.prevZ = t.z;
    if (moved > 0.0005) {
      this.bobT += dt * 16;
      this.hullGroup.position.y = Math.sin(this.bobT) * 0.02;
      this.hullGroup.rotation.z = Math.sin(this.bobT * 0.5) * 0.015;
    } else {
      this.hullGroup.position.y *= 0.85;
      this.hullGroup.rotation.z *= 0.85;
    }

    // 后坐力恢复
    this.recoil = Math.max(0, this.recoil - dt * 1.5);
    this.barrelGroup.position.z = this.recoil;

    // 受击闪白
    if (this.flashT > 0) {
      this.flashT -= dt;
      const on = this.flashT > 0;
      this.hullMat.emissive.setHex(on ? 0xffffff : 0x000000);
      this.turretMat.emissive.setHex(on ? 0xffffff : 0x000000);
      if (on) {
        this.hullMat.emissiveIntensity = 0.8;
        this.turretMat.emissiveIntensity = 0.8;
      }
    }

    // 护盾：无敌期间闪烁
    this.shield.visible = t.protect;
    if (t.protect) {
      const pulse = 0.22 + 0.14 * Math.sin(time * 10);
      (this.shield.material as THREE.MeshBasicMaterial).opacity = pulse;
      const blink = Math.sin(time * 16) > -0.4;
      this.hullMat.opacity = blink ? 1 : 0.35;
      this.hullMat.transparent = !blink;
    } else {
      this.hullMat.opacity = 1;
      this.hullMat.transparent = false;
    }

    // 草丛虚影：草中移动/开火暴露时半透明显示（能隐约看见，不致丢失目标）
    if (vis === 'ghost') {
      this.hullMat.transparent = true;
      this.hullMat.opacity = 0.22;
      this.turretMat.transparent = true;
      this.turretMat.opacity = 0.22;
    } else {
      this.turretMat.transparent = false;
      this.turretMat.opacity = 1;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else if (m !== TRACK_MAT && m !== WHEEL_MAT) m.dispose();
      }
    });
  }
}