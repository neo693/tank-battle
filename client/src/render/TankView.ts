// 3D 坦克：车体 + 炮塔独立旋转、后坐力、受击闪白、护盾闪烁
import * as THREE from 'three';
import type { RenderTank } from '../core/types';

export const TEAM_COLORS = [0x4a90d9, 0xd9534a, 0x5cb85c, 0xf0ad4e, 0x9b59b6, 0x1abc9c];

export class TankView {
  group = new THREE.Group();
  private hullGroup = new THREE.Group();
  private turretGroup = new THREE.Group();
  private hullMat: THREE.MeshLambertMaterial;
  private turretMat: THREE.MeshLambertMaterial;
  private shield: THREE.Mesh;
  private recoil = 0;
  private flashT = 0;
  private baseColor: number;

  constructor(color: number) {
    this.baseColor = color;
    this.hullMat = new THREE.MeshLambertMaterial({ color });
    this.turretMat = new THREE.MeshLambertMaterial({ color });

    // 车体（默认正面朝 -Z）
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.45, 1.3), this.hullMat);
    body.position.y = 0.32;
    body.castShadow = true;
    this.hullGroup.add(body);
    const trackGeo = new THREE.BoxGeometry(0.28, 0.36, 1.5);
    const trackMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(trackGeo, trackMat);
      track.position.set(side * 0.6, 0.28, 0);
      track.castShadow = true;
      this.hullGroup.add(track);
    }

    // 炮塔
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.32, 12), this.turretMat);
    dome.position.y = 0.7;
    dome.castShadow = true;
    this.turretGroup.add(dome);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.95), this.turretMat);
    barrel.position.set(0, 0.7, -0.65);
    barrel.castShadow = true;
    barrel.name = 'barrel';
    this.turretGroup.add(barrel);

    this.group.add(this.hullGroup);
    this.group.add(this.turretGroup);

    // 护盾罩
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0x66ccff, transparent: true, opacity: 0.3, depthWrite: false,
      })
    );
    this.shield.position.y = 0.5;
    this.shield.visible = false;
    this.group.add(this.shield);
  }

  setColor(color: number) {
    this.baseColor = color;
  }

  flash() {
    this.flashT = 0.15;
  }

  kickRecoil() {
    this.recoil = 0.22;
  }

  update(t: RenderTank, dt: number, time: number) {
    this.group.visible = t.alive;
    if (!t.alive) {
      this.shield.visible = false;
      return;
    }
    this.group.position.set(t.x, 0, t.z);
    // 角度约定：模型正面 -Z，rotation.y = -hull
    this.hullGroup.rotation.y = -t.hull;
    this.turretGroup.rotation.y = -t.turret;

    // 后坐力恢复
    this.recoil = Math.max(0, this.recoil - dt * 1.5);
    const barrel = this.turretGroup.getObjectByName('barrel');
    if (barrel) barrel.position.z = -0.65 + this.recoil;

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
      // 重生保护期整体半透明闪烁
      const blink = Math.sin(time * 16) > -0.4;
      this.hullMat.opacity = blink ? 1 : 0.35;
      this.hullMat.transparent = !blink;
    } else {
      this.hullMat.opacity = 1;
      this.hullMat.transparent = false;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}