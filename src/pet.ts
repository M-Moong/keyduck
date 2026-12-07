// The character: markup, typing reactions, blinking, sleep and the celebration burst. Shared by both windows.
import { $ } from "./shared";

export const PET_SVG = `<svg id="pet" class="pet" viewBox="0 0 300 225" aria-hidden="true">
  <g class="body" id="bd">
    <path d="M70 200C58 110 92 44 150 44s92 66 80 156z" class="fur"/>
    <path d="M150 46c-3-19 7-31 25-32-1 18-9 29-25 32z" class="leaf"/>
    <ellipse cx="150" cy="156" rx="46" ry="42" class="face"/>
    <g id="eyes">
      <ellipse class="eye" cx="125" cy="98" rx="6" ry="8"/>
      <ellipse class="eye" cx="175" cy="98" rx="6" ry="8"/>
      <g class="shut" fill="none" stroke-width="4" stroke-linecap="round">
        <path d="M118 100q7 7 14 0"/><path d="M168 100q7 7 14 0"/>
      </g>
    </g>
    <path class="mouth" d="M140 112q10 10 20 0" fill="none" stroke-width="4" stroke-linecap="round"/>
    <circle id="cL" class="cheek" cx="108" cy="114" r="8"/>
    <circle id="cR" class="cheek" cx="192" cy="114" r="8"/>
  </g>
  <rect class="kb" x="60" y="190" width="180" height="26" rx="8"/>
  <g class="kbkeys"><rect x="70" y="196" width="160" height="5" rx="2"/><rect x="70" y="205" width="160" height="5" rx="2"/></g>
  <ellipse id="p0" class="paw" cx="104" cy="178" rx="19" ry="14"/>
  <ellipse id="p1" class="paw" cx="196" cy="178" rx="19" ry="14"/>
  <g class="zz" fill="none" stroke-width="3" stroke-linecap="round">
    <path d="M226 36h14l-14 15h14"/><path d="M248 14h9l-9 10h9"/>
  </g>
</svg>`;

// Inserts the character as the first child of a stage element.
export function mountPet(stage: HTMLElement) {
  stage.insertAdjacentHTML("afterbegin", PET_SVG);
}

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const lastMotion: Record<string, number> = {};
let pawSide = 0;
let blinkTimer = 0;

// WAAPI on transform/opacity only, each one-shot.
export function anim(el: Element, frames: Keyframe[], duration: number) {
  if (!reduceMotion) el.animate(frames, { duration, easing: "ease-out" });
}
// One reaction per `ms` at most, so 4-per-second events don't stack animations.
export function motion(key: string, ms: number, fn: () => void) {
  const now = performance.now();
  if (now - (lastMotion[key] ?? 0) < ms) return;
  lastMotion[key] = now;
  fn();
}
export const tapPaw = () => {
  anim($(pawSide ? "p1" : "p0"), [{ transform: "translateY(0)" }, { transform: "translateY(13px)" }, { transform: "translateY(0)" }], 220);
  pawSide ^= 1;
};
export const hop = (px: number) =>
  anim($("bd"), [{ transform: "translateY(0)" }, { transform: `translateY(${-px}px)` }, { transform: "translateY(0)" }], 260);
export const cheekPop = () =>
  ["cL", "cR"].forEach((id) =>
    anim($(id), [{ transform: "scale(1)" }, { transform: "scale(1.6)" }, { transform: "scale(1)" }], 220),
  );
export const leafSway = () =>
  anim($("pet").querySelector(".leaf")!, [
    { transform: "rotate(0deg)" },
    { transform: "rotate(-12deg)" },
    { transform: "rotate(7deg)" },
    { transform: "rotate(0deg)" },
  ], 520);
export const glance = () =>
  anim($("eyes"), [{ transform: "translateX(0)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" }], 380);

function blink() {
  $("pet").querySelectorAll(".eye").forEach((eye) =>
    anim(eye, [{ transform: "scaleY(1)" }, { transform: "scaleY(0.1)" }, { transform: "scaleY(1)" }], 180),
  );
}
// Blinks only while there is input; stops on idle, stop or hidden.
export function startBlink() {
  if (blinkTimer || reduceMotion || document.hidden) return;
  const next = () => {
    blinkTimer = window.setTimeout(() => {
      blink();
      next();
    }, 2500 + Math.random() * 3000);
  };
  next();
}
export function stopBlink() {
  clearTimeout(blinkTimer);
  blinkTimer = 0;
}

// Asleep: eyes shut and "z" letters. Drowsy: eyes half shut (set while idle).
export function setSleep(on: boolean) {
  $("pet").classList.toggle("sleep", on);
}
export function setDoze(on: boolean) {
  $("pet").classList.toggle("doze", on);
}

export function celebrate() {
  anim($("bd"), [
    { transform: "translateY(0)" },
    { transform: "translateY(-16px)" },
    { transform: "translateY(0)" },
    { transform: "translateY(-10px)" },
    { transform: "translateY(0)" },
  ], 700);
  const host = $("confetti");
  const colors = ["var(--c-keys)", "var(--c-click)", "var(--c-dist)"];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const d = 80 + ((i * 37) % 40);
    const p = document.createElement("i");
    p.style.background = colors[i % 3];
    host.append(p);
    if (reduceMotion) {
      p.remove();
      continue;
    }
    p.animate(
      [
        { transform: "translate(0, 0) scale(0.6)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(1)`, opacity: 0 },
      ],
      { duration: 1000, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "forwards" },
    ).onfinish = () => p.remove();
  }
}
