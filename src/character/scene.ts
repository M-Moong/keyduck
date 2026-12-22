// Scene, lighting and camera shared by the live stage and the still pictures.
import {
  BufferAttribute,
  BufferGeometry,
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  DirectionalLight,
  HemisphereLight,
  Color,
  Mesh,
  PlaneGeometry,
  BoxGeometry,
  SphereGeometry,
  MeshBasicMaterial,
  ShadowMaterial,
  ShaderMaterial,
  PMREMGenerator,
  NeutralToneMapping,
  VSMShadowMap,
  BackSide,
  Vector3,
  Vector4,
} from "three";
import type { P3, Shape } from "./sdf";

export function geometry(s: Shape): BufferGeometry {
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(s.attrs)) g.setAttribute(name, new BufferAttribute(a.data, a.size));
  g.setIndex(new BufferAttribute(s.index, 1));
  return g;
}

function studio() {
  // soft boxes for the reflections
  const s = new Scene();
  const dome = new Mesh(
    new SphereGeometry(10, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      vertexShader:
        "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader:
        "varying vec3 p; void main(){ vec3 c = mix(vec3(.34,.38,.33), vec3(.86,.88,.9), smoothstep(-.5,.7,p.y)); gl_FragColor = vec4(c, 1.); }",
    }),
  );
  s.add(dome);
  const box = (x: number, y: number, z: number, w: number, h: number, i: number, c = "#fff") => {
    const m = new Mesh(new BoxGeometry(w, h, 0.1), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(i) }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  box(-4, 6, 4, 4, 3, 6, "#fff6ea");
  box(6, 3, 1.5, 1.4, 5, 4, "#ffffff");
  box(-6, 2, -3, 2, 5, 3, "#d8fff0");
  box(0, 8, -2, 6, 2, 3);
  return s;
}

export type Stage = ReturnType<typeof makeStage>;
export function makeStage(canvas: HTMLCanvasElement, shadow = 1024) {
  const r = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.toneMapping = NeutralToneMapping;
  r.toneMappingExposure = 1.0;
  r.shadowMap.enabled = true;
  r.shadowMap.type = VSMShadowMap;
  r.setClearColor(0, 0);
  const scene = new Scene(),
    pm = new PMREMGenerator(r);
  scene.environment = pm.fromScene(studio(), 0.03).texture;
  scene.environmentIntensity = 0.62;
  pm.dispose();
  const key = new DirectionalLight("#fff1dd", 2.3);
  key.position.set(-3.2, 6.5, 4.6);
  key.target.position.set(0, 0.8, 0.4);
  key.castShadow = true;
  key.shadow.mapSize.set(shadow, shadow);
  key.shadow.radius = 9;
  key.shadow.blurSamples = 16;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.035;
  Object.assign(key.shadow.camera, { left: -4.6, right: 4.6, top: 4.4, bottom: -4.4, near: 1, far: 16 });
  const rim = new DirectionalLight("#dffff2", 1.3);
  rim.position.set(4, 3.5, -4.5);
  scene.add(key, key.target, rim, new HemisphereLight("#ffffff", "#ffd9b0", 0.55));
  const floor = new Mesh(new PlaneGeometry(14, 14), new ShadowMaterial({ color: "#0d4030", opacity: 0.15 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // Contact shadows: one soft blob each for body, feet and keyboard. xyz = centre and height, w = radius.
  const blobs = Array.from({ length: 4 }, () => new Vector4(0, 0, 9, 1)),
    shape = Array.from({ length: 4 }, () => new Vector4(1, 1, 0, 0));
  const contact = new Mesh(
    new PlaneGeometry(9, 9),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { b: { value: blobs }, s: { value: shape } },
      vertexShader:
        "varying vec2 q; void main(){ vec4 w = modelMatrix * vec4(position, 1.); q = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `varying vec2 q; uniform vec4 b[4]; uniform vec4 s[4];
      void main(){ float a = 1.; for (int i = 0; i < 4; i++) { vec2 d = q - b[i].xy; float c = cos(s[i].z), k = sin(s[i].z); d = mat2(c, k, -k, c) * d / s[i].xy; float h = max(b[i].z, 0.); float r = b[i].w * (1. + h * .5); a *= 1. - .5 * exp(-pow(length(d) / r, 2.) * 2.2) / (1. + h * h * 9. + h * 3.); } gl_FragColor = vec4(.04, .2, .15, 1. - a); }`,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.004;
  scene.add(contact);
  const cam = new PerspectiveCamera(26, 1, 0.1, 400);
  return {
    r,
    scene,
    cam,
    key,
    rim,
    floor,
    contact,
    blobs,
    shape,
    look: (p: P3, t: P3) => {
      cam.position.fromArray(p);
      cam.lookAt(new Vector3().fromArray(t));
    },
  };
}
