// A character as a keycap seen from high up in front, the way the menu bar panel shows it. tools/render.ts takes the
// animals' pictures with this; the panel draws the user's own one itself, in its colour and with its ears and extra.
import { Mesh, type MeshStandardMaterial } from "three";
import type { MeshId } from "./chars";
import type { Own } from "./look";
import { Character, REST } from "./rig";
import { makeStage, type Stage } from "./scene";
import type { Shape } from "./sdf";

export function topView(st: Stage) {
  st.floor.visible = st.contact.visible = false;
  st.cam.fov = 16.8;
  st.cam.updateProjectionMatrix();
  st.look([0, 8.9, 5.82], [0, 0.94, -0.12]);
}

export function topPose(ch: Character, face: object = {}) {
  ch.root.traverse((o) => {
    if (o instanceof Mesh && (o.material as MeshStandardMaterial).alphaMap) o.visible = false;
  });
  // The face looks up to the viewer and the paws lie beside it.
  const pose = { ...REST, ly: 0.75, hLx: -1.12, hRx: 1.12, hLy: 0.5, hRy: 0.5, hLz: 0.5, hRz: 0.5 };
  for (let i = 0; i < 300; i++) ch.apply({ ...pose, ...face }, 1 / 60);
}

// Meshes take about half a second, so they are built away from the page.
function meshes(id: MeshId) {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  return new Promise<Record<string, Shape>>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<{ shapes: Record<string, Shape> }>) => resolve(e.data.shapes);
    worker.onerror = reject;
    worker.postMessage(id);
  }).finally(() => worker.terminate());
}

const SIZE = 208; // as the animals' pictures

export async function ownTop(own: Own): Promise<HTMLCanvasElement> {
  const id = `own-${own.ears}` as const;
  const shapes = await meshes(id);
  const st = makeStage(document.createElement("canvas"));
  try {
    st.r.setPixelRatio(1);
    st.r.setSize(SIZE * 2, SIZE * 2, false);
    topView(st);
    // It moves as the animal whose ears it has, as on the stage (stage.ts).
    const ch = new Character(own.ears === "floppy" ? "dog" : "cat", shapes, id === "own-none");
    ch.nextBlink = 1e9;
    ch.wear(own);
    topPose(ch);
    st.scene.add(ch.root);
    st.r.render(st.scene, st.cam);
    const out = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
    const g = out.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(st.r.domElement, 0, 0, SIZE, SIZE);
    return out;
  } finally {
    st.r.dispose();
    st.r.forceContextLoss();
  }
}
