// 手机触屏双虚拟摇杆（Pointer Events，多点触控）
// 左摇杆：移动；右摇杆：瞄准方向，推到底开火，甩出后松手也开一炮
export interface StickState {
  active: boolean;
  x: number; // [-1,1]
  y: number; // [-1,1]，屏幕向下为正
  mag: number;
}

export class VirtualSticks {
  left: StickState = { active: false, x: 0, y: 0, mag: 0 };
  right: StickState = { active: false, x: 0, y: 0, mag: 0 };
  /** 松手瞬间的“补一炮”标记，由 InputManager 消费 */
  releaseFire = false;

  private el: HTMLDivElement;
  private pointers = new Map<number, 'left' | 'right'>();
  private bases: Record<'left' | 'right', HTMLDivElement>;
  private knobs: Record<'left' | 'right', HTMLDivElement>;
  private origin: Record<'left' | 'right', { x: number; y: number }> = {
    left: { x: 0, y: 0 },
    right: { x: 0, y: 0 },
  };
  private readonly RADIUS = 56;

  constructor(container: HTMLElement) {
    this.el = document.createElement('div');
    Object.assign(this.el.style, {
      position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '20',
    });
    container.appendChild(this.el);

    this.bases = { left: this.makeStick(), right: this.makeStick() };
    this.knobs = { left: this.bases.left.firstElementChild as HTMLDivElement, right: this.bases.right.firstElementChild as HTMLDivElement };
    this.el.appendChild(this.bases.left);
    this.el.appendChild(this.bases.right);
    this.setVisible(false);

    window.addEventListener('pointerdown', this.onDown, { passive: false });
    window.addEventListener('pointermove', this.onMove, { passive: false });
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  setVisible(v: boolean) {
    this.el.style.display = v ? 'block' : 'none';
    if (!v) {
      this.pointers.clear();
      this.left = { active: false, x: 0, y: 0, mag: 0 };
      this.right = { active: false, x: 0, y: 0, mag: 0 };
    }
  }

  private makeStick(): HTMLDivElement {
    const base = document.createElement('div');
    Object.assign(base.style, {
      position: 'absolute', width: `${this.RADIUS * 2}px`, height: `${this.RADIUS * 2}px`,
      borderRadius: '50%', background: 'rgba(255,255,255,0.08)',
      border: '2px solid rgba(255,255,255,0.25)', display: 'none',
    });
    const knob = document.createElement('div');
    Object.assign(knob.style, {
      position: 'absolute', left: '50%', top: '50%',
      width: '48px', height: '48px', marginLeft: '-24px', marginTop: '-24px',
      borderRadius: '50%', background: 'rgba(255,255,255,0.35)',
    });
    base.appendChild(knob);
    return base;
  }

  private isTouch(e: PointerEvent): boolean {
    return e.pointerType === 'touch';
  }

  private onDown = (e: PointerEvent) => {
    if (!this.isTouch(e)) return;
    // 避开 UI 按钮热区
    if ((e.target as HTMLElement).closest('button, input, .ui-block')) return;
    const side = e.clientX < window.innerWidth / 2 ? 'left' : 'right';
    if (this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, side);
    this.origin[side] = { x: e.clientX, y: e.clientY };
    const st = this[side];
    st.active = true;
    this.placeStick(side, e.clientX, e.clientY);
    e.preventDefault();
  };

  private onMove = (e: PointerEvent) => {
    const side = this.pointers.get(e.pointerId);
    if (!side || !this.isTouch(e)) return;
    const o = this.origin[side];
    let dx = e.clientX - o.x;
    let dy = e.clientY - o.y;
    const mag = Math.hypot(dx, dy);
    const clamped = Math.min(mag, this.RADIUS);
    if (mag > 0.001) { dx = (dx / mag) * clamped; dy = (dy / mag) * clamped; }
    const st = this[side];
    st.x = dx / this.RADIUS;
    st.y = dy / this.RADIUS;
    st.mag = clamped / this.RADIUS;
    this.moveKnob(side, dx, dy);
    e.preventDefault();
  };

  private onUp = (e: PointerEvent) => {
    const side = this.pointers.get(e.pointerId);
    if (!side) return;
    this.pointers.delete(e.pointerId);
    const st = this[side];
    if (side === 'right' && st.mag > 0.25 && st.mag < 0.9) this.releaseFire = true;
    st.active = false;
    st.x = 0; st.y = 0; st.mag = 0;
    this.bases[side].style.display = 'none';
  };

  private placeStick(side: 'left' | 'right', x: number, y: number) {
    const b = this.bases[side];
    b.style.display = 'block';
    b.style.left = `${x - this.RADIUS}px`;
    b.style.top = `${y - this.RADIUS}px`;
    this.moveKnob(side, 0, 0);
  }

  private moveKnob(side: 'left' | 'right', dx: number, dy: number) {
    const k = this.knobs[side];
    k.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}