// Timing of a character change: the old one shrinks into a keycap, the keycap spins until the new one is ready,
// then the new one pops out. No drawing in here.
const OUT = 0.28;
const CAP = 0.12; // at least; longer while the new character is being built
const IN = 0.38;

// Shoots past 1 and comes back.
const pop = (u: number) => 1 + 2.6 * (u - 1) ** 3 + 1.6 * (u - 1) ** 2;

export class Change<C> {
  phase: "done" | "out" | "cap" | "in" = "done";
  /** Size of the character on the stage: 0 while only the keycap is there. */
  size = 1;
  /** Share of the phase that has passed. */
  u = 0;
  private t = 0;
  private from = 1;
  private next: C | null = null;

  /** Another character was chosen. Whoever was on the way is forgotten. */
  leave() {
    this.next = null;
    if (this.phase === "done" || this.phase === "in") {
      this.from = this.size;
      this.enter("out");
    }
  }

  /** The chosen character can be shown. */
  arrive(c: C) {
    this.next = c;
  }

  private enter(phase: Change<C>["phase"]) {
    this.phase = phase;
    this.t = this.u = 0;
  }

  /** Returns the character to put on the stage at this moment, hidden in the keycap. */
  step(dt: number): C | null {
    if (this.phase === "done") return null;
    this.t += dt;
    if (this.phase === "out") {
      this.u = Math.min(1, this.t / OUT);
      this.size = this.from * (1 - this.u * this.u);
      if (this.u === 1) this.enter("cap");
    } else if (this.phase === "cap") {
      this.u = Math.min(1, this.t / CAP);
      if (this.u === 1 && this.next) {
        const c = this.next;
        this.next = null;
        this.enter("in");
        return c;
      }
    } else {
      this.u = Math.min(1, this.t / IN);
      this.size = Math.max(0, pop(this.u));
      if (this.u === 1) {
        this.size = 1;
        this.enter("done");
      }
    }
    return null;
  }
}
