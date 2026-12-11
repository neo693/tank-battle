// 地形渲染：倒角块 InstancedMesh + 风动草叶 + 出生点标记 + 道具光柱
import * as THREE from 'three';
import { CELL, HALF } from '../../../shared/constants';
import { TILE, SPAWN_CELLS } from '../../../shared/mapData';
import { cellToWorld } from '../../../shared/physics';
import type { RenderPickup } from '../core/types';

const PICKUP_COLORS = [0xffffff, 0x6ee76e, 0x66ccff, 0xffd24a, 0xff7ad9];
const windUniform = { value: 0 };

/** 倒角立方体：底面在 y=0，XZ 居中 */
function beveledBoxGeo(w: number, h: number, d: number, b = 0.09): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const x = w / 2 - b;
  const z = d / 2 - b;
  s.moveTo(-x, -d / 2);
  s.lineTo(x, -d / 2);
  s.lineTo(w / 2, -z);
  s.lineTo(w / 2, z);
  s.lineTo(x, d / 2);
  s.lineTo(-x, d / 2);
  s.lineTo(-w / 2, z);
  s.lineTo(-w / 2, -z);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: h - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  return geo;
}

export class MapView {
  private scene: THREE.Scene;
  private meshes: Partial<Record<number, THREE.InstancedMesh>> = {};
  private cellInstance = new Map<number, { type: number; idx: number }>();
  private pickupGroup = new THREE.Group();
  private pickupMeshes = new Map<number, THREE.Group>();
  private dummy = new THREE.Object3D();
  private decoGroup = new THREE.Group();
  private waterMesh: THREE.InstancedMesh | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scene.add(this.pickupGroup);
    this.scene.add(this.decoGroup);
  }

  /** 根据服务端 tiles 全量重建 */
  build(tiles: number[]) {
    this.clear();
    const counts: Record<number, number> = {};
    for (const t of tiles) counts[t] = (counts[t] ?? 0) + 1;

    const mk = (type: number, color: number, h: number, opts: Record<string, unknown> = {}) => {
      const mat = new THREE.MeshLambertMaterial({ color, ...opts });
      const geo = beveledBoxGeo(CELL * 0.96, h, CELL * 0.96);
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, counts[type] ?? 0));
      im.castShadow = type === TILE.BRICK || type === TILE.STEEL;
      im.receiveShadow = true;
      this.scene.add(im);
      this.meshes[type] = im;
      return im;
    };

    mk(TILE.BRICK, 0xb5533c, 1.0);
    mk(TILE.STEEL, 0x9aa4ad, 1.1);
    this.waterMesh = mk(TILE.WATER, 0x3d7fd6, 0.15, { transparent: true, opacity: 0.85 }) ?? null;
    this.buildGrass(tiles, counts[TILE.GRASS] ?? 0);
    this.buildSpawns();

    const counters: Record<number, number> = {};
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 20; c++) {
        const type = tiles[r * 20 + c];
        if (type === TILE.EMPTY || type === TILE.GRASS) continue;
        const im = this.meshes[type]!;
        const idx = counters[type] ?? 0;
        counters[type] = idx + 1;
        const [x, z] = cellToWorld(c, r);
        this.dummy.position.set(x, 0, z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        im.setMatrixAt(idx, this.dummy.matrix);
        this.cellInstance.set(r * 20 + c, { type, idx });
      }
    }
    for (const [type, im] of Object.entries(this.meshes)) {
      if (Number(type) === TILE.GRASS) continue; // 草叶单独计数
      im!.count = counters[Number(type)] ?? 0;
      im!.instanceMatrix.needsUpdate = true;
    }
  }

  /** 草丛：每格 7 根锥形体草叶，顶点着色器风动摆动 */
  private buildGrass(tiles: number[], cellCount: number) {
    if (cellCount <= 0) return;
    const BLADES = 7;
    const geo = new THREE.ConeGeometry(0.09, 1.1, 4);
    geo.translate(0, 0.55, 0); // 底面对齐 y=0，便于按高度加权摆动
    const mat = new THREE.MeshLambertMaterial({
      color: 0x3fae4a, transparent: true, opacity: 0.92, side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniform;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float phase = instanceMatrix[3].x * 0.8 + instanceMatrix[3].z * 1.1;
          float sway = sin(uTime * 2.2 + phase) * 0.16 * position.y;
          transformed.x += sway;
          transformed.z += sway * 0.4;
        }`
      );
    };
    const im = new THREE.InstancedMesh(geo, mat, cellCount * BLADES);
    this.meshes[TILE.GRASS] = im;
    let n = 0;
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 20; c++) {
        if (tiles[r * 20 + c] !== TILE.GRASS) continue;
        const [cx, cz] = cellToWorld(c, r);
        for (let i = 0; i < BLADES; i++) {
          this.dummy.position.set(
            cx + (Math.random() - 0.5) * 1.6,
            0,
            cz + (Math.random() - 0.5) * 1.6
          );
          this.dummy.rotation.y = Math.random() * Math.PI;
          this.dummy.scale.set(1, 0.7 + Math.random() * 0.6, 1);
          this.dummy.updateMatrix();
          im.setMatrixAt(n++, this.dummy.matrix);
        }
      }
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
  }

  /** 出生点标记环 */
  private buildSpawns() {
    const geo = new THREE.RingGeometry(0.75, 0.95, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false,
    });
    for (const [c, r] of SPAWN_CELLS) {
      const [x, z] = cellToWorld(c, r);
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.015, z);
      this.decoGroup.add(ring);
    }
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

  syncPickups(list: RenderPickup[], time: number) {
    const seen = new Set<number>();
    for (const p of list) {
      seen.add(p.id);
      let g = this.pickupMeshes.get(p.id);
      if (!g) {
        g = new THREE.Group();
        const color = PICKUP_COLORS[p.type] ?? 0xffffff;
        const core = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.38),
          new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.5 })
        );
        core.position.y = 0.75;
        // 道具光柱： additive 渐变圆柱
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.3, 3.2, 12, 1, true),
          new THREE.MeshBasicMaterial({
            color, transparent: true, opacity: 0.18,
            blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
          })
        );
        pillar.position.y = 1.6;
        g.add(core, pillar);
        this.pickupGroup.add(g);
        this.pickupMeshes.set(p.id, g);
      }
      const core = g.children[0];
      core.position.y = 0.75 + Math.sin(time * 3 + p.id) * 0.12;
      core.rotation.y = time * 2;
      g.position.set(p.x, 0, p.z);
    }
    for (const [id, g] of this.pickupMeshes) {
      if (!seen.has(id)) {
        this.pickupGroup.remove(g);
        g.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            const m = o.material;
            if (Array.isArray(m)) m.forEach((x) => x.dispose());
            else m.dispose();
          }
        });
        this.pickupMeshes.delete(id);
      }
    }
  }

  /** 每帧：水面波光 + 草叶风动 */
  animate(time: number) {
    windUniform.value = time;
    if (!this.waterMesh) return;
    const mat = this.waterMesh.material as THREE.MeshLambertMaterial;
    mat.opacity = 0.72 + 0.16 * Math.sin(time * 1.8);
    mat.color.setHSL(0.58, 0.62, 0.5 + 0.06 * Math.sin(time * 2.6));
  }

  private clear() {
    for (const im of Object.values(this.meshes)) {
      if (!im) continue;
      this.scene.remove(im);
      im.dispose(); // 释放 InstancedMesh 自身的 instanceMatrix GPU 缓冲（geometry.dispose 不覆盖）
      im.geometry.dispose();
      (im.material as THREE.Material).dispose();
    }
    this.meshes = {};
    this.cellInstance.clear();
    this.decoGroup.clear();
  }
}

export { HALF };