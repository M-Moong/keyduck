// The character over the desktop. The window "overlay" is the dashboard's page with all but the character, its
// bubble and the first-aid button hidden (styles.css); src-tauri/src/overlay.rs places it and reads the pointer.
// The character is on one window at a time, and what happened to it goes along.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type { Stage } from "./character/stage";

export const OVERLAY = "overlay";
const BUBBLE = 90; // as in overlay.rs
const SIDE = 60;
const SYNC_MS = 250;
const PROBE_MS = 150; // the character moves under a pointer that does not

/** From the character's middle to the edges of the work area, and the side of its box. */
export interface Room {
  size: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Which of those sides have no other display beyond them: left, right, top, bottom. */
  walls?: boolean[];
}

/** The bubble and the button go to the side with room; the character stays. `cut` is what is off screen. */
export function arrange(room: Room, width: number) {
  return {
    below: room.top < room.size / 2 + BUBBLE,
    kitLeft: room.right < room.size / 2 + SIDE,
    cutLeft: Math.max(0, width / 2 - room.left),
    cutRight: Math.max(0, width / 2 - room.right),
  };
}

interface Snapshot {
  holder: string;
  room: Room | null;
}

export interface Page<Extra> {
  pack(): Extra;
  unpack(extra: Extra): void;
}

/** Whether the character is on this window. */
export let holding = true;

export async function shareStage<Extra>(label: string, stage: Stage, page: Page<Extra>) {
  const take = (holder: string) => {
    holding = holder === label;
    stage.setMirror(!holding);
  };
  // Both windows show the character. What happens to it in one (a blow, a treatment, a mark) is told to the other.
  const other = label === OVERLAY ? "main" : OVERLAY;
  let told = "";
  setInterval(() => {
    const now = stage.syncKey;
    if (now === told) return;
    const first = !told; // what it started with is not news
    told = now;
    if (first || !now) return;
    void emit("sync", { to: other, stage: stage.snapshot() });
  }, SYNC_MS);
  await listen<{ to: string; stage: ReturnType<Stage["snapshot"]> }>("sync", ({ payload }) => {
    if (payload.to !== label) return;
    stage.restore(payload.stage);
    told = stage.syncKey;
  });
  await listen<string>("holder", ({ payload }) => {
    if ((payload === label) === holding) return;
    if (holding) void emit("handoff", { to: payload, stage: stage.snapshot(), page: page.pack() });
    take(payload);
  });
  await listen<{ to: string; stage: ReturnType<Stage["snapshot"]>; page: Extra }>("handoff", ({ payload }) => {
    if (payload.to !== label) return;
    stage.restore(payload.stage);
    page.unpack(payload.page);
  });
  take((await invoke<Snapshot>("get_overlay")).holder);
  // Covered by other windows the dashboard draws nothing, and a treatment would never end there: the overlay keeps
  // the record until the dashboard can be seen again.
  if (label !== OVERLAY) {
    const seen = () => void invoke("overlay_seen", { on: !document.hidden });
    document.addEventListener("visibilitychange", seen);
    seen();
  }
}

/** The overlay window's own part: layout by the screen's edges, click-through, dragging and the menu. */
export async function bindOverlay(stage: Stage, picker: () => Record<string, unknown>) {
  const root = document.documentElement;
  let last: Room | null = null;
  const apply = (r: Room) => {
    last = r;
    const a = arrange(r, innerWidth);
    root.style.setProperty("--box", `${r.size}px`);
    root.style.setProperty("--cut-left", `${a.cutLeft}px`);
    root.style.setProperty("--cut-right", `${a.cutRight}px`);
    root.toggleAttribute("data-below", a.below);
    root.toggleAttribute("data-kit-left", a.kitLeft);
    // In world units: the box is 3.5 of them wide (show.ts draw).
    const sides = (["left", "right", "top", "bottom"] as const).filter((_, i) => r.walls?.[i]);
    stage.setWalls(Object.fromEntries(sides.map((s) => [s, (r[s] * 3.5) / r.size])));
    stage.resize();
  };
  addEventListener("resize", () => last && apply(last));

  let pointer: [number, number] | null = null;
  let solid = false;
  const onButton = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest("#kit");
  const probe = () => {
    if (!pointer || stage.pressed) return;
    const [x, y] = pointer;
    const next = onButton(x, y) || stage.solid(x, y);
    stage.point(x, y, next);
    if (next !== solid) void invoke("overlay_hit", { solid: (solid = next) });
  };
  let resting = false;
  setInterval(() => {
    probe();
    const now = stage.resting;
    if (now !== resting) void invoke("overlay_resting", { on: (resting = now) });
  }, PROBE_MS);

  stage.onDrag = (on) => void invoke("overlay_drag", { on });
  addEventListener("contextmenu", (e) => {
    e.preventDefault();
    void invoke("overlay_menu", picker());
  });

  await listen<Room>("overlay-room", ({ payload }) => apply(payload));
  await listen<[number, number] | null>("overlay-cursor", ({ payload }) => {
    pointer = payload;
    // Outside the window the backend lets clicks through by itself.
    if (!payload) {
      solid = false;
      stage.point(0, 0, false);
    } else probe();
  });
  // Read after listening, so that no change falls between.
  const { room } = await invoke<Snapshot>("get_overlay");
  if (room) apply(room);
}
