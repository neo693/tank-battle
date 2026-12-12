// 地形渲染：倒角块 InstancedMesh + 风动草叶 + 出生点标记 + 道具光柱
import * as THREE from 'three';
import { CELL, HALF } from '../../../shared/constants';
import { TILE } from '../../../shared/mapData';
import { cellToWorld } from '../../../shared/physics';
import type { RenderPickup } from '../core/types';

const PICKUP_COLORS = [0xffffff, 0x6ee76e, 0x66ccff, 0xffd24a, 0xff7ad9];
const windUniform = { value: 0 };

/** 道具光晕贴图（径向渐变，所有道具共享） */
let glowTex: THREE.Texture | null = null;
function getGlowTex(): THREE.Texture {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.25)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(cv);
  return glowTex;
}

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
  private grassBase: THREE.InstancedMesh | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scene.add(this.pickupGroup);
    this.scene.add(this.decoGroup);
  }

  /** 根据服务端 tiles 全量重建；第三人称模式拉高砖/钢墙以真实遮挡视线 */
  build(tiles: number[], tallWalls = false) {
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

    mk(TILE.BRICK, 0xb5533c, tallWalls ? 2.4 : 1.0);
    mk(TILE.STEEL, 0x9aa4ad, tallWalls ? 2.8 : 1.1);
    this.waterMesh = mk(TILE.WATER, 0x3d7fd6, 0.15, { transparent: true, opacity: 0.85 }) ?? null;
    this.buildGrass(tiles, counts[TILE.GRASS] ?? 0);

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

  /** 草丛：深绿底板 + 每格 10 根加粗草叶，顶点着色器风动摆动 */
  private buildGrass(tiles: number[], cellCount: number) {
    if (cellCount <= 0) return;
    // 草地底板：让草丛区域在远视/俯视下有一眼可辨的色块
    const base = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.96, 0.12, 1.96),
      new THREE.MeshLambertMaterial({ color: 0x2e7d3a }),
      cellCount
    );
    let bn = 0;
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 20; c++) {
        if (tiles[r * 20 + c] !== TILE.GRASS) continue;
        const [x, z] = cellToWorld(c, r);
        this.dummy.position.set(x, 0.06, z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        base.setMatrixAt(bn++, this.dummy.matrix);
      }
    }
    base.count = bn;
    base.instanceMatrix.needsUpdate = true;
    this.grassBase = base;
    this.scene.add(base);

    const BLADES = 10;
    const geo = new THREE.ConeGeometry(0.14, 1.35, 4);
    geo.translate(0, 0.675, 0); // 底面对齐 y=0，便于按高度加权摆动
    const mat = new THREE.MeshLambertMaterial({
      color: 0x53c95f, transparent: true, opacity: 0.95, side: THREE.DoubleSide,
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
            cx + (Math.random() - 0.5) * 1.5,
            0.1,
            cz + (Math.random() - 0.5) * 1.5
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

  // 出生点标记环已移除：静态灰环易与道具光圈混淆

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
        // 不受光照影响的自发光本体（暗色地图上也醒目）
        const core = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.55),
          new THREE.MeshBasicMaterial({ color })
        );
        core.position.y = 0.85;
        // additive 光晕 billboard，脉动呼吸
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: getGlowTex(), color, transparent: true,
            blending: THREE.AdditiveBlending, depthWrite: false,
          })
        );
        glow.position.y = 0.85;
        // 地面光圈：俯视视角下快速定位
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.55, 0.78, 24),
          new THREE.MeshBasicMaterial({
            color, transparent: true, opacity: 0.45,
            blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.03;
        g.add(core, glow, ring);
        this.pickupGroup.add(g);
        this.pickupMeshes.set(p.id, g);
      }
      const core = g.children[0] as THREE.Mesh;
      const glow = g.children[1] as THREE.Sprite;
      const ring = g.children[2] as THREE.Mesh;
      const bob = 0.85 + Math.sin(time * 3 + p.id) * 0.15;
      core.position.y = bob;
      glow.position.y = bob;
      const pulse = 2.3 + 0.5 * Math.sin(time * 4 + p.id);
      glow.scale.set(pulse, pulse, 1);
      // 光圈缓慢旋转 + 透明度呼吸
      ring.rotation.z = time * 0.8;
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.15 * Math.sin(time * 4 + p.id);
      core.rotation.y = time * 2;
      g.position.set(p.x, 0, p.z);
    }
    for (const [id, g] of this.pickupMeshes) {
      if (!seen.has(id)) {
        this.pickupGroup.remove(g);
        g.traverse((o) => {
          if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
            if (o instanceof THREE.Mesh) o.geometry.dispose();
            const m = o.material;
            if (Array.isArray(m)) m.forEach((x) => x.dispose());
            else m.dispose(); // 共享的 glowTex 不在此列，永不 dispose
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
    if (this.grassBase) {
      this.scene.remove(this.grassBase);
      this.grassBase.dispose();
      this.grassBase.geometry.dispose();
      (this.grassBase.material as THREE.Material).dispose();
      this.grassBase = null;
    }
    this.meshes = {};
    this.cellInstance.clear();
    this.decoGroup.clear();
  }
}

export { HALF };