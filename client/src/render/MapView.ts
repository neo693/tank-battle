// 地形渲染：InstancedMesh 合批 + 砖块实时销毁；道具小挂件
import * as THREE from 'three';
import { CELL, HALF } from '../../../shared/constants';
import { TILE } from '../../../shared/mapData';
import { cellToWorld } from '../../../shared/physics';
import type { RenderPickup } from '../core/types';

const PICKUP_COLORS = [0xffffff, 0x6ee76e, 0x66ccff, 0xffd24a, 0xff7ad9];

export class MapView {
  private scene: THREE.Scene;
  private meshes: Partial<Record<number, THREE.InstancedMesh>> = {};
  private waterMesh: THREE.InstancedMesh | null = null;
  private cellInstance = new Map<number, { type: number; idx: number }>();
  private pickupGroup = new THREE.Group();
  private pickupMeshes = new Map<number, THREE.Mesh>();
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scene.add(this.pickupGroup);
  }

  /** 根据服务端 tiles 全量重建 */
  build(tiles: number[]) {
    this.clear();
    const counts: Record<number, number> = {};
    for (const t of tiles) counts[t] = (counts[t] ?? 0) + 1;

    const mk = (type: number, color: number, h: number, _y: number, opts: Record<string, unknown> = {}) => {
      const mat = new THREE.MeshLambertMaterial({ color, ...opts });
      const geo = new THREE.BoxGeometry(CELL * 0.98, h, CELL * 0.98);
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, counts[type] ?? 0));
      im.castShadow = type === TILE.BRICK || type === TILE.STEEL;
      im.receiveShadow = true;
      this.scene.add(im);
      this.meshes[type] = im;
      return im;
    };

    mk(TILE.BRICK, 0xb5533c, 1.0, 0.5);
    mk(TILE.STEEL, 0x9aa4ad, 1.1, 0.55);
    this.waterMesh = mk(TILE.WATER, 0x3d7fd6, 0.15, 0.08, { transparent: true, opacity: 0.85 }) ?? null;
    const grass = mk(TILE.GRASS, 0x2f8f3a, 1.4, 0.7, { transparent: true, opacity: 0.65, depthWrite: false });
    if (grass) grass.renderOrder = 5;

    const counters: Record<number, number> = {};
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 20; c++) {
        const type = tiles[r * 20 + c];
        if (type === TILE.EMPTY) continue;
        const im = this.meshes[type]!;
        const idx = counters[type] ?? 0;
        counters[type] = idx + 1;
        const [x, z] = cellToWorld(c, r);
        this.dummy.position.set(x, this.baseY(type), z);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        im.setMatrixAt(idx, this.dummy.matrix);
        this.cellInstance.set(r * 20 + c, { type, idx });
      }
    }
    for (const [type, im] of Object.entries(this.meshes)) {
      im!.count = counters[Number(type)] ?? 0;
      im!.instanceMatrix.needsUpdate = true;
    }
  }

  private baseY(type: number): number {
    if (type === TILE.BRICK) return 0.5;
    if (type === TILE.STEEL) return 0.55;
    if (type === TILE.WATER) return 0.08;
    if (type === TILE.GRASS) return 0.7;
    return 0.5;
  }

  /** 砖墙被摧毁：把对应实例缩到 0 */
  destroyBrick(cellIdx: number) {
    const rec = this.cellInstance.get(cellIdx);
    if (!rec || rec.type !== TILE.BRICK) return;
    const im = this.meshes[TILE.BRICK];
    if (!im) return;
    this.dummy.position.set(0, -10, 0);
    this.dummy.scale.set(0.001, 0.001, 0.001);
    this.dummy.updateMatrix();
    im.setMatrixAt(rec.idx, this.dummy.matrix);
    im.instanceMatrix.needsUpdate = true;
    this.cellInstance.delete(cellIdx);
  }

  /** 每帧：水面波光涌动 */
  animate(time: number) {
    if (!this.waterMesh) return;
    const mat = this.waterMesh.material as THREE.MeshLambertMaterial;
    mat.opacity = 0.72 + 0.16 * Math.sin(time * 1.8);
    mat.color.setHSL(0.58, 0.62, 0.5 + 0.06 * Math.sin(time * 2.6));
  }

  syncPickups(list: RenderPickup[], time: number) {
    const seen = new Set<number>();
    for (const p of list) {
      seen.add(p.id);
      let m = this.pickupMeshes.get(p.id);
      if (!m) {
        m = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.4),
          new THREE.MeshLambertMaterial({
            color: PICKUP_COLORS[p.type] ?? 0xffffff,
            emissive: PICKUP_COLORS[p.type] ?? 0xffffff,
            emissiveIntensity: 0.4,
          })
        );
        this.pickupGroup.add(m);
        this.pickupMeshes.set(p.id, m);
      }
      m.position.set(p.x, 0.7 + Math.sin(time * 3 + p.id) * 0.15, p.z);
      m.rotation.y = time * 2;
    }
    for (const [id, m] of this.pickupMeshes) {
      if (!seen.has(id)) {
        this.pickupGroup.remove(m);
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        this.pickupMeshes.delete(id);
      }
    }
  }

  private clear() {
    for (const im of Object.values(this.meshes)) {
      if (!im) continue;
      this.scene.remove(im);
      im.geometry.dispose();
      (im.material as THREE.Material).dispose();
    }
    this.meshes = {};
    this.cellInstance.clear();
  }
}

export { HALF };