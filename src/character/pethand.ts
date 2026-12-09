// The soft hand that takes the cursor's place while petting. It lags a little behind the pointer, leans into the
// way it moves, hovers above the character, settles on it when pressed, and rises again when let go.
const { exp, max, min } = Math;
const LIFT = 16; // px above the pointer when hovering
const AWAY = 2.2; // how far up it goes as it leaves, in hover heights

export class PetHand {
  private x = 0;
  private y = 0;
  private tx = 0;
  private ty = 0;
  private lift = 1;
  private liftTo = 1;
  private leaving = 0; // seconds left of the rise after letting go
  private down = false;
  /** How fast the hand moves across, in px a second. */
  vx = 0;

  constructor(
    private el: HTMLElement,
    private calm: () => boolean,
  ) {}

  /** `snap`: the hand has just appeared, so it starts there instead of gliding in. */
  to(x: number, y: number, snap = false) {
    this.tx = x;
    this.ty = y;
    if (snap) {
      this.x = x;
      this.y = y;
      this.vx = 0;
    }
  }

  press(on: boolean) {
    this.down = on;
    this.liftTo = on ? 0 : AWAY;
    this.leaving = on ? 0 : 0.16;
  }

  step(dt: number) {
    if (this.leaving > 0 && (this.leaving -= dt) <= 0) this.liftTo = 1;
    const still = this.calm();
    const follow = still ? 1 : 1 - exp(-dt * (this.down ? 14 : 24));
    const nx = this.x + (this.tx - this.x) * follow;
    const v = (nx - this.x) / max(dt, 1e-3);
    this.vx += (v - this.vx) * (1 - exp(-dt * 12));
    this.x = nx;
    this.y += (this.ty - this.y) * follow;
    this.lift += (this.liftTo - this.lift) * (still ? 1 : 1 - exp(-dt * (this.down ? 20 : 11)));
    // Pressed: wider and flatter, and the faster it sweeps the more it leans.
    const press = this.down ? 1 - min(1, this.lift) : 0;
    const lean = still ? 0 : max(-16, min(16, this.vx * 0.012));
    this.el.style.transform = `translate(${this.x}px, ${this.y - this.lift * LIFT}px) rotate(${lean}deg) scale(${1 + press * 0.05}, ${1 - press * 0.08})`;
  }
}
