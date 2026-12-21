// What the rig audit reads off the character in the page (see rig-audit.spec.mjs). `measure` is sent to the page
// as text, so it takes nothing from outside. It skins the body mesh the way the shader does, on the CPU, and measures
// every visible face part and limb against that surface. Distances are in stage units (the body is 1.5 high).
export function measure() {
  const { show } = window.__stage;
  const ch = show.ch;
  const V3 = ch.bodyPoint(0, 0, 0).constructor;
  ch.root.updateMatrixWorld(true);
  const inv = ch.root.matrixWorld.clone().invert();

  // The deformed body, the way the vertex shader makes it: its points and the way each one faces.
  const mesh = ch.root.children[0].geometry.attributes;
  const [P, N, L] = [mesh.position.array, mesh.normal.array, mesh.aLimb.array];
  const n = mesh.position.count;
  const o = new V3(),
    q = new V3();
  const skinned = (i, dx, dy, dz) => {
    const x = P[i * 3] + dx,
      y = P[i * 3 + 1] + dy,
      z = P[i * 3 + 2] + dz;
    ch.skin(x, y, z, o);
    const w = L[i * 3 + 1];
    if (w > 0) {
      const b = Math.round(L[i * 3]),
        k = L[i * 3 + 2];
      q.set(x, y, z).applyMatrix4(ch.bones[b]);
      const a = q.x,
        c = q.y,
        d = q.z;
      q.set(x, y, z).applyMatrix4(ch.bones[b + 1]);
      o.set(
        o.x * (1 - w) + (a + (q.x - a) * k) * w,
        o.y * (1 - w) + (c + (q.y - c) * k) * w,
        o.z * (1 - w) + (d + (q.z - d) * k) * w,
      );
    }
    return ch.dent(o);
  };
  // The way each point faces is the cross of its two tangents as deformed: a normal does not deform like a tangent.
  const at = new Float32Array(n * 3),
    to = new Float32Array(n * 3);
  const t1 = new V3(),
    t2 = new V3(),
    p0 = new V3();
  for (let i = 0; i < n; i++) {
    const nx = N[i * 3],
      ny = N[i * 3 + 1],
      nz = N[i * 3 + 2];
    t1.set(nx, ny, nz)
      .cross(Math.abs(ny) < 0.9 ? q.set(0, 1, 0) : q.set(1, 0, 0))
      .normalize();
    t2.set(nx, ny, nz).cross(t1);
    p0.copy(skinned(i, 0, 0, 0));
    at[i * 3] = p0.x;
    at[i * 3 + 1] = p0.y;
    at[i * 3 + 2] = p0.z;
    const a = skinned(i, t1.x * 0.02, t1.y * 0.02, t1.z * 0.02)
      .clone()
      .sub(p0);
    const b = skinned(i, t2.x * 0.02, t2.y * 0.02, t2.z * 0.02)
      .clone()
      .sub(p0);
    a.cross(b).normalize();
    to[i * 3] = a.x;
    to[i * 3 + 1] = a.y;
    to[i * 3 + 2] = a.z;
  }
  // Cells of 0.12, to find the nearest point of the surface; `only` leaves out the vertices that are this much limb.
  const CELL = 0.12;
  const key = (x, y, z) => ((x + 40) | 0) * 1e6 + ((y + 40) | 0) * 1e3 + ((z + 40) | 0);
  const grid = (only) => {
    const g = new Map();
    for (let i = 0; i < n; i++) {
      if (L[i * 3 + 1] > only) continue;
      const k = key(Math.floor(at[i * 3] / CELL), Math.floor(at[i * 3 + 1] / CELL), Math.floor(at[i * 3 + 2] / CELL));
      (g.get(k) ?? g.set(k, []).get(k)).push(i);
    }
    return g;
  };
  const body = grid(0.01),
    skin = grid(0.6); // with the root of a limb, where a blow on it lands on the flank
  // Signed distance to the surface (negative inside) and the surface's normal there; null when nothing is near.
  const near = (g, x, y, z) => {
    const cx = Math.floor(x / CELL),
      cy = Math.floor(y / CELL),
      cz = Math.floor(z / CELL);
    let best = -1,
      bd = 1e9;
    for (let r = 1; r <= 3 && best < 0; r++)
      for (let a = -r; a <= r; a++)
        for (let b = -r; b <= r; b++)
          for (let c = -r; c <= r; c++) {
            const list = g.get(key(cx + a, cy + b, cz + c));
            if (list)
              for (const i of list) {
                const d = (at[i * 3] - x) ** 2 + (at[i * 3 + 1] - y) ** 2 + (at[i * 3 + 2] - z) ** 2;
                if (d < bd) [bd, best] = [d, i];
              }
          }
    if (best < 0) return null;
    const s =
      (x - at[best * 3]) * to[best * 3] +
      (y - at[best * 3 + 1]) * to[best * 3 + 1] +
      (z - at[best * 3 + 2]) * to[best * 3 + 2];
    return { d: Math.sqrt(bd) * (s < 0 ? -1 : 1), h: s, n: [to[best * 3], to[best * 3 + 1], to[best * 3 + 2]] };
  };

  const rows = [];
  const shown = (obj) => {
    for (; obj && obj !== ch.root.parent; obj = obj.parent) if (!obj.visible) return false;
    return true;
  };
  const v = new V3();
  const pose = show.pose;
  // A face part: how near its nearest point is to the skin, how far its farthest stands out, and how it is turned.
  const part = (name, g, samples = 40) => {
    if (!g || !shown(g)) return;
    let min = 1e9,
      max = -1e9,
      count = 0;
    g.traverse((m) => {
      if (!m.isMesh || !shown(m)) return;
      const M = inv.clone().multiply(m.matrixWorld),
        pos = m.geometry.attributes.position,
        step = Math.ceil(pos.count / samples);
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(M);
        const s = near(body, v.x, v.y, v.z);
        if (!s) continue;
        count++;
        min = Math.min(min, s.d);
        max = Math.max(max, s.d);
      }
    });
    if (!count) return;
    const M = inv.clone().multiply(g.matrixWorld);
    v.set(0, 0, 0).applyMatrix4(M);
    const s = near(body, v.x, v.y, v.z);
    const z = new V3(0, 0, 1).transformDirection(M);
    const tilt = s
      ? (Math.acos(Math.max(-1, Math.min(1, z.x * s.n[0] + z.y * s.n[1] + z.z * s.n[2]))) * 180) / Math.PI
      : 0;
    rows.push({ part: name, gap: min, out: max, tilt, sd: s?.d ?? 99, press: ch.u.uPush.value.w });
  };
  ch.eyes.forEach((e, i) => {
    part(i ? "eyeR" : "eyeL", e.g);
    part(i ? "browR" : "browL", e.brow);
  });
  part("billUp", ch.up);
  part("billLow", ch.low);
  part("nose", ch.nose);
  part("smile", ch.smile);
  part("mouth", ch.hole);
  part("tongue", ch.tongue);
  ch.whisk.forEach((w, i) => part("whisker" + i, w.g));

  // What a blow leaves on the body: the lump grows out of the head; the bruise is skin of its own, measured at each of
  // its vertices as the body's are.
  const { lump, patchAt } = show.brawl;
  if (lump.visible && shown(lump)) {
    lump.updateMatrixWorld(true);
    part("lump", lump, 400);
  }
  if (ch.bruise?.visible && shown(ch.bruise)) {
    const pos = ch.bruise.geometry.attributes.position;
    let min = 1e9,
      max = -1e9,
      fmin = 1e9,
      fmax = -1e9;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const f = ch.f([v.x, v.y, v.z]); // against the body as modelled, with what grows out of it
      fmin = Math.min(fmin, f);
      fmax = Math.max(fmax, f);
      ch.skin(v.x, v.y, v.z, v);
      const s = near(skin, ...ch.dent(v).toArray());
      if (!s) continue;
      min = Math.min(min, s.h);
      max = Math.max(max, s.h);
    }
    // How far the middle of the bruise lies from the point that was hit, along the skin (what is left of the distance after the lift).
    const row = { part: "bruise", gap: min, out: max, tilt: 0, sd: 0, press: ch.u.uPush.value.w, slide: 0, fmin, fmax };
    if ("p" in patchAt) {
      const hit = ch.dent(ch.skin(patchAt.p[0], patchAt.p[1], patchAt.p[2], new V3()));
      v.fromBufferAttribute(pos, 0);
      const c = ch.dent(ch.skin(v.x, v.y, v.z, v));
      const s = near(skin, c.x, c.y, c.z);
      row.sd = s?.h ?? 0;
      row.slide = Math.sqrt(Math.max(0, c.distanceToSquared(hit) - row.sd ** 2));
    }
    rows.push(row);
  }

  // Hands and feet: the centre of the tip of each limb, against the body.
  for (const name of ["armL", "armR", "legL", "legR"]) {
    const l = ch.limbs[name];
    let sx = 0,
      sy = 0,
      sz = 0,
      c = 0,
      low = 1e9,
      top = -1e9;
    for (let i = 0; i < n; i++) {
      if (Math.round(L[i * 3]) !== l.i || L[i * 3 + 1] < 0.5) continue;
      low = Math.min(low, at[i * 3 + 1]);
      top = Math.max(top, at[i * 3 + 1]);
      if (L[i * 3 + 2] < 0.9) continue;
      sx += at[i * 3];
      sy += at[i * 3 + 1];
      sz += at[i * 3 + 2];
      c++;
    }
    if (!c) continue;
    const tip = new V3(sx / c, sy / c, sz / c);
    // Back to the body as modelled (a few rounds of undoing the skin), to ask its own outline.
    const Binv = ch.body.clone().invert();
    const goal = tip.clone().applyMatrix4(Binv),
      p0 = goal.clone();
    for (let k = 0; k < 8; k++) {
      ch.skin(p0.x, p0.y, p0.z, o);
      p0.add(goal.clone().sub(o.applyMatrix4(Binv)));
    }
    const s = { d: ch.plain([p0.x, p0.y, p0.z]) };
    // How far the hand ends up from where the pose sent it (stage units), and where the limb bent.
    const side = name.endsWith("L") ? "L" : "R";
    const a = ch.bones[l.i],
      b = ch.bones[l.i + 1];
    const root = l.r.clone().applyMatrix4(a),
      mid = l.m.clone().applyMatrix4(a),
      end = l.t.clone().applyMatrix4(b);
    const d1 = mid.clone().sub(root).normalize(),
      d2 = end.clone().sub(mid).normalize();
    const bend = (Math.acos(Math.max(-1, Math.min(1, d1.dot(d2)))) * 180) / Math.PI;
    const rest =
      (Math.acos(Math.max(-1, Math.min(1, l.d1.clone().normalize().dot(l.d2.clone().normalize())))) * 180) / Math.PI;
    let reach = 0,
      want = 0;
    if (name.startsWith("arm")) {
      const t = new V3(pose["h" + side + "x"], pose["h" + side + "y"], pose["h" + side + "z"]);
      const tb = t.clone().applyMatrix4(ch.body);
      t.lerp(tb, pose["hb" + side]);
      reach = t.distanceTo(end);
      want = t.distanceTo(root);
    }
    // The ball over a swollen paw: how far its middle is from the paw's.
    const ball = ch.swellOf[name.endsWith("L") ? 0 : 1];
    let swell = 0;
    if (name.startsWith("arm") && ball.visible) {
      v.copy(ball.position);
      swell = v.distanceTo(tip);
    }
    rows.push({
      part: name,
      swell,
      inside: s ? -s.d : 0,
      bend: bend - rest,
      reach,
      want,
      have: end.distanceTo(root),
      low,
      top,
      foot: name.startsWith("leg") ? low - pose["f" + side + "y"] : 0,
      press: ch.u.uPush.value.w,
      fy: pose["f" + side + "y"],
      fb: pose.fb,
    });
  }
  return rows;
}

// What may be off, and by how much. A row is { a: the act, part, ... } from `measure`; this returns what is wrong in it.
const PRESSED = (row) => Math.abs(row.press) > 0.005; // a critical's press dents the face and flings the body: wider room
export function judge(row) {
  const bad = [];
  const add = (kind, amount) => bad.push({ kind, amount: +amount.toFixed(2) });
  // A hot character's shaking wrings and flings the body: the face's lines turn over or sink and the arms flail, for a moment.
  const wrung = /^(heat:[68]|rush)/.test(row.a);
  const p = row.part.replace(/\d$/, "").replace(/[LR]$/, "");
  if (["eye", "brow", "nose", "smile", "whisker"].includes(p)) {
    // (the puppy's smile line rides up over its tongue when that is out, by design)
    if (row.gap > (PRESSED(row) ? 0.15 : 0.07)) add("float", row.gap);
    if (row.out < (PRESSED(row) ? -0.05 : 0.01) && !wrung) add("sunk", 0.01 - row.out);
    if (row.tilt > (PRESSED(row) ? 60 : 45) && !wrung) add("tilt", row.tilt);
  } else if (p === "arm" || p === "leg") {
    if (row.swell > 0.2) add("swell", row.swell);
    // Not while blown up (a balloon is bigger than its outline) blown to bits (the keyboard going off throws it about) lifted up to be revived (the legs tuck in) knocked out and kicked about lying down, or recoiling from a blow while typing.
    if (
      row.inside > 0.35 &&
      !row.press &&
      !wrung &&
      !/^(motion:balloon|fall:boom|revive|kick|ko|typinghit)$/.test(row.a)
    )
      add("inside", row.inside);
    if (p === "arm" && row.bend > 140) add("bend", row.bend);
    if (p === "leg" && row.fb < 0.5 && row.bend > 155) add("bend", row.bend);
    // Standing: the foot on the ground it was sent to. Blows fling the body and a beetle lies on its back, a long petting melts it: by design.
    const flung = /^(crit|lump|bruise|motion:beetle|pet:long)/.test(row.a);
    if (p === "leg" && row.fb < 0.5 && Math.abs(row.fy) < 0.03 && !row.press && !flung && Math.abs(row.foot) > 0.12)
      add("foot", Math.abs(row.foot));
  }
  return bad;
}
