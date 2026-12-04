import { invoke } from "@tauri-apps/api/core";

interface Dashboard {
  running: boolean;
  keys: number;
  left_clicks: number;
  right_clicks: number;
  middle_clicks: number;
  move_m: number;
  hourly: number[];
}

const $ = (id: string) => document.getElementById(id)!;
const toggle = $("toggle") as HTMLButtonElement;
const chart = $("chart");
const errorEl = $("error");
let running = false;

const fmt = (n: number) => n.toLocaleString();

function showError(msg: string) {
  errorEl.textContent = msg;
  errorEl.hidden = msg === "";
}

function render(d: Dashboard) {
  running = d.running;
  toggle.textContent = running ? "Stop" : "Start";
  $("status").textContent = running ? "Counting" : "Stopped";
  $("keys").textContent = fmt(d.keys);
  const clicks = d.left_clicks + d.right_clicks + d.middle_clicks;
  $("clicks").textContent = fmt(clicks);
  $("clicks-detail").textContent = `L ${fmt(d.left_clicks)} · R ${fmt(d.right_clicks)} · M ${fmt(d.middle_clicks)}`;
  $("move").textContent = `${d.move_m.toFixed(1)} m`;

  const max = Math.max(1, ...d.hourly);
  chart.replaceChildren(
    ...d.hourly.map((v, h) => {
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.style.height = `${(v / max) * 100}%`;
      bar.title = `${h}:00 — ${fmt(v)}`;
      return bar;
    }),
  );
}

async function refresh() {
  try {
    render(await invoke<Dashboard>("get_dashboard"));
  } catch (e) {
    showError(String(e));
  }
}

toggle.addEventListener("click", async () => {
  showError("");
  try {
    await invoke(running ? "stop_tracking" : "start_tracking");
  } catch (e) {
    showError(String(e));
  }
  await refresh();
});

refresh();
setInterval(refresh, 1000);
