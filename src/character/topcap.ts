// Pictures of a character taken on the spot. From high up in front, the way the menu bar panel shows it (tools/render.ts
// takes the animals' pictures with this view too): the user's own one, in its colour and with its ears, and whoever
// wears a hat. And from the front, for the settings' tiles under a hat.
import { Mesh, type MeshStandardMaterial } from "three";
import type { CharId, MeshId } from "./chars";
import { meshOf, type Look } from "./look";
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

/** The panel's faces, in its order (keycap.ts): fresh, tired, knocked out. */
export const TOP_FACES = [
  {},
  { mouth: 0.9, tongue: 1, lid: 0.4, brow: 1, browA: -1 },
  { mouth: 0.8, tongue: 1, ko: 1 },
];

// One 3D scene for all the pictures a window takes: a new one each time would in the end push out the oldest, which
// is the character's own stage.
let studio: Stage | null = null;

// Each look, posed each way, as a square picture.
async function pictures(looks: Look[], aim: (st: Stage) => void, poses: ((ch: Character) => void)[], size: number) {
  const shapes = await Promise.all(looks.map((look) => meshes(meshOf(look))));
  if (!studio || studio.r.getContext().isContextLost()) studio = makeStage(document.createElement("canvas"));
  const st = studio;
  st.r.setPixelRatio(1);
  st.r.setSize(size * 2, size * 2, false);
  aim(st);
  return looks.map((look, i) => {
    const id = meshOf(look);
    // An own character moves as the animal whose ears it has, as on the stage (stage.ts).
    const body = id === "own-floppy" ? "dog" : id.startsWith("own-") ? "cat" : (id as CharId);
    const ch = new Character(body, shapes[i], id === "own-none");
    ch.nextBlink = 1e9;
    ch.wear(look.own);
    ch.setHat(look.hat);
    st.scene.add(ch.root);
    const out = poses.map((pose) => {
      pose(ch);
      st.r.render(st.scene, st.cam);
      const c = Object.assign(document.createElement("canvas"), { width: size, height: size });
      const g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(st.r.domElement, 0, 0, size, size);
      return c;
    });
    st.scene.remove(ch.root);
    return out;
  });
}

/** The panel's pictures of the user's own character (one) or of an animal under a hat (one for each face). */
export async function capViews(look: Look): Promise<HTMLCanvasElement[]> {
  const faces = look.own ? TOP_FACES.slice(0, 1) : TOP_FACES;
  const poses = faces.map((face) => (ch: Character) => topPose(ch, face));
  return (await pictures([look], topView, poses, 208))[0]; // as the animals' pictures
}

/** The camera and the pose of the animals' stills (tools/render.ts), for those that wear a hat or are one's own. */
export async function frontStills(looks: Look[]) {
  const aim = (st: Stage) => {
    st.floor.visible = st.contact.visible = false;
    st.cam.fov = 20;
    st.cam.updateProjectionMatrix();
    st.look([0, 3.1, 8.6], [0, 1.08, 0]);
  };
  const pose = (ch: Character) => {
    for (let i = 0; i < 300; i++) ch.apply({ ...REST, mouth: ch.id === "duck" ? 0.25 : 0 }, 1 / 60);
  };
  return (await pictures(looks, aim, [pose], 192)).map(([c]) => c.toDataURL());
}

export const hatStills = (characters: CharId[], hat: Look["hat"]) =>
  frontStills(characters.map((character) => ({ character, own: null, hat })));
