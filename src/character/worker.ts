// Builds the meshes away from the page, which would otherwise freeze for about half a second per character.
import { charShapes, type BodyId } from "./chars";
import { propShapes } from "./props";

self.onmessage = (e: MessageEvent<BodyId | "props">) => {
  const shapes = e.data === "props" ? propShapes() : charShapes(e.data);
  const buffers = Object.values(shapes).flatMap((s) => [
    s.index.buffer,
    ...Object.values(s.attrs).map((a) => a.data.buffer),
  ]);
  (self as unknown as Worker).postMessage({ id: e.data, shapes }, buffers as ArrayBuffer[]);
};
