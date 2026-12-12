// 统一输入抽象：屏蔽 PC 键鼠与手机触屏差异，输出 moveDir / aimAngle / firing
import * as THREE from 'three';
import { HALF } from '../../../shared/constants';
import { angleTo } from '../../../shared/physics';
import type { ViewMode } from '../../../shared/protocol';
import { VirtualSticks } from '../ui/VirtualSticks';
import type { SceneManager } from './SceneManager';

export class InputManager {
  moveX = 0;
  moveZ = 0;
  aim = 0;
  firing = false;
  viewMode: ViewMode = 'topdown';
  cameraYaw = 0;
  pointerLocked = false;
  onPointerLockChange?: (locked: boolean) => void;

  private keys = new Set<string>();
  private mouseNDC = new THREE.Vector2();
  private mouseInArea = false;
  private mouseDown = false;
  private tpsActive = false;
  private selfX = 0;
  private selfZ = 0;
  private selfHull = 0;
  private fireQueue = 0; // 松手补炮的剩余生效时间
  private aimPointBuf = { x: 0, z: 0 };
  /** 鼠标在地面上的指向点（准星用），鼠标不在游戏区域或触屏/TPS 模式为 null */
  aimPoint: { x: number; z: number } | null = null;
  readonly sticks: VirtualSticks;

  constructor(private scene: SceneManager, private touchDevice: boolean) {
    this.sticks = new VirtualSticks(document.body);

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
      this.mouseInArea = false;
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (this.viewMode === 'tps' && this.pointerLocked) {
        this.cameraYaw += e.movementX * 0.0032;
        return;
      }
      this.mouseInArea = true;
      this.mouseNDC.set(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1
      );
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.scene.renderer.domElement;
      if (!this.pointerLocked) this.mouseDown = false;
      this.onPointerLockChange?.(this.pointerLocked);
    });
    document.documentElement.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') this.mouseInArea = false;
    });
    document.documentElement.addEventListener('mouseleave', () => {
      this.mouseInArea = false;
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !(e.target as HTMLElement).closest('button, input, .ui-block')) {
        if (this.viewMode === 'tps' && this.tpsActive && !this.touchDevice && !this.pointerLocked) {
          const el = this.scene.renderer.domElement;
          if (el.requestPointerLock) {
            try {
              const ret = el.requestPointerLock() as unknown as Promise<void> | undefined;
              ret?.catch?.(() => {});
            } catch {
              /* ignore */
            }
            return;
          }
        }
        this.mouseDown = true;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setViewMode(mode: ViewMode) {
    this.viewMode = mode;
    if (mode !== 'tps') this.exitPointerLock();
  }

  setTpsActive(active: boolean) {
    this.tpsActive = active;
    if (!active) this.exitPointerLock();
  }

  resetCameraYaw(yaw: number) {
    this.cameraYaw = yaw;
  }

  exitPointerLock() {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  setTouchMode(v: boolean) {
    this.sticks.setVisible(v);
  }

  setSelf(x: number, z: number, hull: number) {
    this.selfX = x;
    this.selfZ = z;
    this.selfHull = hull;
  }

  /** 每帧调用，产出统一输入 */
  update(dt = 1 / 60): void {
    const ls = this.sticks.left;
    const rs = this.sticks.right;

    if (this.viewMode === 'tps') {
      // ---- 第三人称：键盘 Q/E 与右摇杆水平转视角 ----
      if (this.keys.has('KeyQ')) this.cameraYaw -= 2.4 * dt;
      if (this.keys.has('KeyE')) this.cameraYaw += 2.4 * dt;
      if (rs.active && Math.abs(rs.x) > 0.12) {
        this.cameraYaw += rs.x * 2.8 * dt;
      }

      // ---- 相对相机朝向移动 ----
      let fwd = 0;
      let strafe = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
      if (ls.active && ls.mag > 0.15) {
        strafe = ls.x;
        fwd = -ls.y;
      }
      const m = Math.hypot(fwd, strafe);
      if (m > 1) { fwd /= m; strafe /= m; }
      const s = Math.sin(this.cameraYaw);
      const c = Math.cos(this.cameraYaw);
      this.moveX = fwd * s + strafe * c;
      this.moveZ = -fwd * c + strafe * s;

      this.aim = this.cameraYaw;
      this.aimPoint = null;

      // ---- 开火 ----
      this.fireQueue = Math.max(0, this.fireQueue - dt);
      if (this.sticks.releaseFire) {
        this.fireQueue = 0.2;
        this.sticks.releaseFire = false;
      }
      const stickFire = rs.active && rs.mag > 0.88;
      this.firing = this.mouseDown || this.keys.has('Space') || stickFire || this.fireQueue > 0;
      return;
    }

    // ---- 俯视模式：世界方向移动 ----
    let mx = 0;
    let mz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (ls.active && ls.mag > 0.15) { mx = ls.x; mz = ls.y; }
    const m = Math.hypot(mx, mz);
    if (m > 1) { mx /= m; mz /= m; }
    this.moveX = mx;
    this.moveZ = mz;

    // ---- 瞄准 ----
    if (rs.active && rs.mag > 0.2) {
      // 触屏：摇杆方向即炮口方向（屏幕上方 = 世界 -Z）
      this.aim = Math.atan2(rs.x, -rs.y);
      this.aimPoint = null;
    } else if (this.mouseInArea || this.mouseDown) {
      const hit = this.scene.screenToGround(this.mouseNDC.x, this.mouseNDC.y);
      const inArena = hit !== null && Math.abs(hit.x) <= HALF && Math.abs(hit.z) <= HALF;
      if (hit && (inArena || this.mouseDown)) {
        this.aim = angleTo(hit.x - this.selfX, hit.z - this.selfZ);
        if (this.mouseInArea && inArena) {
          this.aimPointBuf.x = hit.x;
          this.aimPointBuf.z = hit.z;
          this.aimPoint = this.aimPointBuf;
        } else {
          this.aimPoint = null;
        }
      } else {
        // 鼠标在主战场范围外且未按住开火：炮筒朝车身正前方
        this.aim = this.selfHull;
        this.aimPoint = null;
      }
    } else {
      // 鼠标不在窗口内（或触屏未推右摇杆）：炮筒朝车身正前方
      this.aim = this.selfHull;
      this.aimPoint = null;
    }

    // ---- 开火 ----
    this.fireQueue = Math.max(0, this.fireQueue - dt);
    if (this.sticks.releaseFire) {
      this.fireQueue = 0.2;
      this.sticks.releaseFire = false;
    }
    const stickFire = rs.active && rs.mag > 0.9;
    this.firing = this.mouseDown || this.keys.has('Space') || stickFire || this.fireQueue > 0;
  }
}