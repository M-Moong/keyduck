// Milestone toast: a small card the backend shows over other apps. It never takes focus.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { lookOf, type Look } from "./character/look";
import { Still } from "./character/still";
import { Bag } from "./character/mood";
import { LINES, type Line } from "./says";
import { $, MILESTONE, setText, state, stepLabel, t, translate, type Settings } from "./shared";

const SHOW_MS = 4000; // exit starts here; the backend hides the window at 5 s
const EXIT_MS = 260; // matches the exit animation in toast.css
let timer = 0;
let still: Still;
let look: Look = { character: "duck", own: null, hat: "" };
const popup = new Bag<Line>(LINES.popup);
let offering = false; // the card offers an update: it stays, and a click does not open the dashboard

function exit(then?: () => void) {
  clearTimeout(timer);
  const card = $("card");
  card.classList.remove("in");
  card.classList.add("out");
  window.setTimeout(() => then?.(), EXIT_MS);
}

async function show(p: { keys: number; test: boolean }) {
  offering = false;
  $("stage").classList.remove("dance");
  $("t-install").hidden = true;
  try {
    const s = await invoke<Settings>("get_settings");
    translate(s.language);
    still.set((look = await lookOf(s)));
  } catch {
    // keep the current language and character
  }
  // A test below the first step shows 10,000 / 1만, never "0".
  const step = Math.max(MILESTONE, Math.floor(p.keys / MILESTONE) * MILESTONE);
  setText("t-title", t("toastTitle", { n: stepLabel(step) }));
  setText("t-line", p.test ? t("toastTestLine") : popup.next()[state.lang === "ko" ? 0 : 1]);
  $("t-tag").hidden = !p.test;

  const card = $("card");
  card.classList.remove("in", "out");
  void card.offsetWidth; // restart the entrance
  card.classList.add("in");
  still.hop();
  clearTimeout(timer);
  timer = window.setTimeout(() => exit(), SHOW_MS);
}

async function offer(version: string) {
  try {
    const s = await invoke<Settings>("get_settings");
    translate(s.language);
    still.set((look = await lookOf(s)));
  } catch {
    // keep the current language and character
  }
  offering = true;
  setText("t-title", t("updateTitle"));
  setText("t-line", t("updateLine", { v: version }));
  $("t-tag").hidden = true;
  const install = $("t-install") as HTMLButtonElement;
  install.hidden = false;
  install.disabled = false;
  install.removeAttribute("aria-busy");
  install.removeAttribute("aria-label");
  install.textContent = t("updateInstall");
  $("stage").classList.remove("dance");
  const card = $("card");
  card.classList.remove("in", "out");
  void card.offsetWidth;
  card.classList.add("in");
  still.hop();
  clearTimeout(timer);
}

async function install() {
  const button = $("t-install") as HTMLButtonElement;
  button.disabled = true;
  button.setAttribute("aria-busy", "true"); // draws the spinner (toast.css)
  button.setAttribute("aria-label", t("toastUpdating"));
  button.textContent = "";
  setText("t-title", t("toastUpdating"));
  still.set(look, true);
  $("stage").classList.add("dance");
  try {
    await invoke("install_update"); // the app restarts when this succeeds
  } catch {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.removeAttribute("aria-label");
    button.textContent = t("updateInstall");
    setText("t-title", t("updateTitle"));
    setText("t-line", t("updateFailed"));
    still.set(look);
    $("stage").classList.remove("dance");
  }
}

async function init() {
  still = new Still($("stage"));
  $("t-install").addEventListener("click", (e) => {
    e.stopPropagation();
    void install();
  });
  $("card").addEventListener("click", () => {
    if (offering) return;
    void invoke("open_main", { view: "dashboard" });
  });
  $("t-close").addEventListener("click", (e) => {
    e.stopPropagation();
    exit(() => void invoke("hide_toast").catch(() => {}));
  });
  await listen<{ version: string }>("toast-update", (e) => void offer(e.payload.version));
  await listen<{ keys: number; test: boolean }>("toast-show", (e) => void show(e.payload));
}

void init();
