// 炮弹渲染：对象池复用（禁止高频 new），曳光弹造型 = 发光弹头 + 拉长拖影
import * as THREE from 'three';
import type { RenderBullet } from '../core/types';

const POOL = 40;

export class BulletView {
  private group = new THREE.Group();
  private pool: THREE.Mesh[] = [];

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const geo = new THREE.CapsuleGeometry(0.09, 0.45, 4, 8);
    geo.rotateX(Math.PI / 2); // 烘进几何体：胶囊从 Y 轴转到 Z 轴，之后只需旋转 rotation.y
    for (let i = 0; i < POOL; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd24a });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.group.add(m);
      this.pool.push(m);
    }
  }

  /** 每帧同步：曳光弹沿飞行方向拉伸，末端带光晕 */
  update(bullets: RenderBullet[], time: number) {
    const n = Math.min(bullets.length, this.pool.length);
    for (let i = 0; i < this.pool.length; i++) {
      const m = this.pool[i];
      if (i >= n) {
        m.visible = false;
        continue;
      }
      const b = bullets[i];
      m.visible = true;
      m.position.set(b.x, 0.6, b.z);
      // 角度约定：forward = (sin(dir), -cos(dir))；几何体沿 +Z，rotation.y = π - dir
      m.rotation.set(0, Math.PI - b.dir, 0);
      // 轻微脉动，像曳光弹
      const s = 1 + 0.15 * Math.sin(time * 40 + b.id);
      m.scale.set(s, s, 1.3 + 0.2 * Math.sin(time * 33 + b.id));
      (m.material as THREE.MeshBasicMaterial).color.setHSL(
        0.12, 1, 0.55 + 0.15 * Math.sin(time * 50 + b.id)
      );
    }
  }

  dispose() {
    for (const m of this.pool) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}