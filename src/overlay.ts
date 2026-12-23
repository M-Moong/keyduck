// The character over the desktop. The window "overlay" is the dashboard's page with all but the character, its
// bubble and the first-aid button hidden (styles.css); src-tauri/src/overlay.rs places it and reads the pointer.
// The character is on one window at a time, and what happened to it goes along.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type { Stage } from "./character/stage";
import { SIZE_MAX, SIZE_MIN, SIZE_STEP, showSize } from "./shared";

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
  let checked = 0;
  stage.onFrame(() => {
    const t = performance.now();
    if (t - checked < SYNC_MS) return;
    checked = t;
    const now = stage.syncKey;
    if (now === told) return;
    const first = !told; // what it started with is not news
    told = now;
    if (first || !now) return;
    void emit("sync", { to: other, stage: stage.snapshot() });
  });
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

/** What the right click menu shows and does; read again each time it opens. */
export interface MenuSpec {
  words: { items: string; screen: string; size: string; bubble: string; settings: string; hide: string };
  /** id, icon (svg markup), name */
  tools: [string, string, string][];
  tool: string;
  /** Percent of the largest size, `SIZE_MIN` to `SIZE_MAX` */
  size: number;
  bubble: boolean;
  pickTool(id: string): void;
  setSize(percent: number): void;
  setBubble(on: boolean): void;
  openSettings(): void;
  hide(): void;
}

/** The overlay window's own part: layout by the screen's edges, click-through, dragging and the menu. */
export async function bindOverlay(stage: Stage, menu: () => MenuSpec) {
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
    dirty = true;
  };
  addEventListener("resize", () => last && apply(last));

  let pointer: [number, number] | null = null;
  let solid = false;
  let dirty = true; // the character, the window or the menu changed since the last probe
  const onButton = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest(".kit");
  const box = document.getElementById("omenu")!;
  // While it is open the whole window takes clicks, so that one outside the menu closes it.
  const probe = () => {
    dirty = false;
    if (!pointer) return;
    if (stage.pressed) return void (dirty = true); // again once it is let go
    const [x, y] = pointer;
    const next = !box.hidden || onButton(x, y) || stage.solid(x, y);
    stage.point(x, y, next);
    if (next !== solid) void invoke("overlay_hit", { solid: (solid = next) });
  };
  let resting = false;
  let probed = 0;
  // The character moves under a pointer that does not: only while it moves, and about every PROBE_MS.
  stage.onFrame(() => {
    dirty ||= stage.moving;
    const t = performance.now();
    if (dirty && t - probed >= PROBE_MS) {
      probed = t;
      probe();
    }
    const now = stage.resting;
    if (now !== resting) void invoke("overlay_resting", { on: (resting = now) });
  });

  stage.onDrag = (on) => void invoke("overlay_drag", { on });
  // Behind another app the page gets no hover and sets no cursor, so the row under the pointer, as the backend
  // reports it, is marked here and the backend is asked for the pointing hand.
  let hot: HTMLElement | null = null;
  let hand = false;
  const close = () => {
    if (box.hidden) return;
    box.hidden = true;
    box.replaceChildren();
    void invoke("overlay_menu", { on: false });
    hot = null;
    if (hand) void invoke("overlay_hand", { on: (hand = false) });
    probe();
  };
  const row = (label: string, onClick: () => void, checked?: boolean) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (checked !== undefined) {
      b.setAttribute("role", "menuitemcheckbox");
      b.setAttribute("aria-checked", String(checked));
    } else b.setAttribute("role", "menuitem");
    b.onclick = onClick;
    return b;
  };
  const title = (text: string) =>
    Object.assign(document.createElement("div"), { className: "omenu-title", textContent: text });
  // The pointer decides the name: the button under it, nothing between buttons or elsewhere in the menu.
  const showTip = (b: HTMLElement | null) => {
    const tip = box.querySelector<HTMLElement>(".omenu-tip");
    if (!tip) return;
    tip.hidden = !b;
    if (!b) return;
    const r = b.getBoundingClientRect();
    tip.textContent = b.getAttribute("aria-label");
    tip.style.left = `${r.left + r.width / 2 - tip.offsetWidth / 2}px`;
    tip.style.top = `${r.top - tip.offsetHeight - 4}px`;
  };
  const tipAt = (x: number, y: number) =>
    showTip(document.elementFromPoint(x, y)?.closest<HTMLElement>(".omenu-tools button") ?? null);
  const aim = (x: number, y: number) => {
    const el = box.hidden ? null : document.elementFromPoint(x, y)?.closest<HTMLElement>("#omenu button, #omenu input");
    if (el !== hot) {
      hot?.classList.remove("hot");
      el?.classList.add("hot");
      hot = el ?? null;
    }
    if (el || hand) void invoke("overlay_hand", { on: (hand = !!el) });
    tipAt(x, y);
  };
  const open = (x: number, y: number) => {
    const m = menu();
    const tip = Object.assign(document.createElement("div"), { className: "omenu-tip", hidden: true });
    const tools = document.createElement("div");
    tools.className = "omenu-tools";
    tools.setAttribute("role", "group");
    tools.setAttribute("aria-label", m.words.items);
    tools.append(
      ...m.tools.map(([id, icon, name]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = icon;
        b.setAttribute("aria-label", name);
        b.setAttribute("aria-pressed", String(id === m.tool));
        b.onfocus = () => showTip(b);
        b.onblur = () => (tip.hidden = true);
        b.onclick = () => (m.pickTool(id), close());
        return b;
      }),
    );
    const slider = document.createElement("label");
    slider.className = "omenu-size";
    const range = document.createElement("input");
    range.type = "range";
    range.min = String(SIZE_MIN);
    range.max = String(SIZE_MAX);
    range.step = String(SIZE_STEP);
    range.value = String(m.size);
    const percent = Object.assign(document.createElement("output"), { className: "omenu-pct" });
    slider.append(Object.assign(document.createElement("span"), { textContent: m.words.size }), range, percent);
    showSize(range);
    range.oninput = () => (showSize(range), m.setSize(+range.value));
    box.replaceChildren(
      title(m.words.items),
      tools,
      tip,
      title(m.words.screen),
      slider,
      row(m.words.bubble, () => (m.setBubble(!m.bubble), close()), m.bubble),
      row(m.words.settings, () => (m.openSettings(), close())),
      row(m.words.hide, () => (m.hide(), close())),
    );
    // Only what is on screen counts: the window reaches past the screen's edge where the character stands near it.
    // It is flipped to the other side of the pointer where it does not fit, then kept inside.
    const gap = 4;
    const span = (whole: number, back: number, ahead: number, walls?: boolean[], i = 0) => [
      walls?.[i] ? Math.max(0, whole / 2 - back) : 0,
      walls?.[i + 1] ? Math.min(whole, whole / 2 + ahead) : whole,
    ];
    const [x0, x1] = span(innerWidth, last?.left ?? 0, last?.right ?? 0, last?.walls, 0);
    const [y0, y1] = span(innerHeight, last?.top ?? 0, last?.bottom ?? 0, last?.walls?.slice(2), 0);
    const lo = [x0, y0];
    const hi = [x1, y1];
    box.style.maxHeight = `${hi[1] - lo[1] - 2 * gap}px`;
    box.hidden = false;
    // The window keeps its size and place while the menu is open (overlay.rs place), so the size bar cannot move it.
    void invoke("overlay_menu", { on: true });
    const place = (at: number, size: number, min: number, max: number) =>
      Math.max(min + gap, Math.min(at + size > max - gap ? at - size : at, max - gap - size));
    const mx = place(x, box.offsetWidth, lo[0], hi[0]);
    const my = place(y, box.offsetHeight, lo[1], hi[1]);
    // From the window's middle, where the character stays: a size change moves the window's edges, not this.
    box.style.left = `calc(50% + ${mx - innerWidth / 2}px)`;
    box.style.top = `calc(50% + ${my - innerHeight / 2}px)`;
    probe();
  };
  addEventListener("contextmenu", (e) => {
    e.preventDefault();
    open(e.clientX, e.clientY);
  });
  box.addEventListener("pointermove", (e) => aim(e.clientX, e.clientY));
  box.addEventListener("pointerleave", () => showTip(null));
  addEventListener("pointerdown", (e) => !box.contains(e.target as Node) && close(), true);
  addEventListener("keydown", (e) => e.key === "Escape" && close());

  await listen<Room>("overlay-room", ({ payload }) => apply(payload));
  await listen<[number, number] | null>("overlay-cursor", ({ payload }) => {
    pointer = payload;
    if (payload && !box.hidden) aim(...payload);
    // Outside the window the backend lets clicks through by itself.
    if (!payload) {
      close();
      solid = false;
      stage.point(0, 0, false);
    } else probe();
  });
  // Where the app being worked in is, from the character's middle in points; null when there is none.
  await listen<[number, number] | null>("overlay-front", ({ payload }) => stage.lookToward(payload));
  // Read after listening, so that no change falls between.
  const { room } = await invoke<Snapshot>("get_overlay");
  if (room) apply(room);
}
