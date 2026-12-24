// The own keycap character: making one in the settings panel, what is saved, and the sticker on the 3D character.
import { expect, test } from "@playwright/test";
import { crc32, deflateSync } from "node:zlib";
import { open, resize } from "./helpers.mjs";

// A drawn photo: a round yellow face on blue. `clear` leaves the blue out, so the PNG is see-through.
async function photo(page, { clear = false, type = "image/png" } = {}) {
  const data = await page.evaluate(
    ([clear, type]) => {
      const c = Object.assign(document.createElement("canvas"), { width: 400, height: 300 });
      const g = c.getContext("2d");
      if (!clear) {
        g.fillStyle = "#4aa3df";
        g.fillRect(0, 0, 400, 300);
      }
      const dot = (x, y, r, fill) => {
        g.fillStyle = fill;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      };
      dot(200, 150, 120, "#e8a33a");
      dot(160, 120, 16, "#3a2415");
      dot(240, 120, 16, "#3a2415");
      dot(200, 195, 34, "#8c3b1c");
      return c.toDataURL(type).split(",")[1];
    },
    [clear, type],
  );
  return Buffer.from(data, "base64");
}

const choose = (page, buffer, name = "photo.png") =>
  page.setInputFiles("#own-file", { name, mimeType: "application/octet-stream", buffer });
const panel = async (page) => {
  await page.evaluate(() => document.querySelector("#devpanel")?.remove());
  await page.click("#open-settings");
};
const saved = (page) => page.evaluate(() => window.__mock.sent && window.__TAURI_INTERNALS__.invoke("get_settings"));
const worn = (page) =>
  page.evaluate(() => {
    const ch = window.__stage.show.ch;
    return ch.own && { ...ch.own, image: true, face: ch.faceGroup.visible, body: ch.id };
  });
const step = (page, n) => expect(page.locator("#own-count")).toHaveText(`${n}/5`);
// What the system's cut-out answers on a Mac: the round face of the drawn photo.
const systemCuts = (page) =>
  page.evaluate(() => {
    window.__cut = async (png) => {
      const img = await createImageBitmap(new Blob([png], { type: "image/png" }));
      const mask = new Uint8Array(img.width * img.height);
      for (let i = 0; i < mask.length; i++)
        if (Math.hypot((i % img.width) - 200, Math.floor(i / img.width) - 150) < 120) mask[i] = 255;
      return mask.buffer;
    };
  });

test("from a photo to the character: circle, colour, ears and extra, done", async ({ page }) => {
  await open(page);
  await panel(page);
  await expect(page.locator("#own-start")).toContainText("사진은 이 컴퓨터 밖으로 안 나가요");
  await choose(page, await photo(page));
  await step(page, 2);
  // Nothing was found by the system (as on Windows): the circle does it.
  await expect(page.locator("#own-note")).toContainText("동그라미로 골라");
  await expect(page.locator("#own-bg")).toBeHidden();
  expect(await worn(page)).toBeNull(); // the character is untouched until the cut-out is fine

  const crop = page.locator("#own-crop");
  await crop.scrollIntoViewIfNeeded();
  const b = await crop.boundingBox();
  await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.45, b.y + b.height * 0.42, { steps: 4 });
  await page.mouse.up();
  // And its dot makes it smaller.
  const dot = [0.55 + 0.42 / Math.SQRT2, 0.52 + 0.42 / Math.SQRT2];
  await page.mouse.move(b.x + b.width * dot[0], b.y + b.height * dot[1]);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * (dot[0] - 0.05), b.y + b.height * (dot[1] - 0.05), { steps: 4 });
  await page.mouse.up();

  await page.click("#own-next");
  await step(page, 3);
  await expect.poll(() => worn(page)).toMatchObject({ ears: "none", deco: "", face: false, body: "cat" });
  await expect(page.locator(".own-swatch")).toHaveCount(6);
  await page.click('.own-swatch[aria-label="색 4"]');
  await expect.poll(() => worn(page)).toMatchObject({ color: "#8f86c9" });
  expect((await saved(page)).picture).toBeNull();

  await page.click("#own-next");
  await step(page, 4);
  await page.click('[data-own-ears="floppy"]');
  await page.click('[data-own-deco="bow"]');
  await expect.poll(() => worn(page)).toMatchObject({ ears: "floppy", deco: "bow", body: "dog" });
  await page.click("#own-next");
  await step(page, 5);
  await expect(page.locator("#own-art")).toHaveAttribute("src", /^data:image\/png/);
  await page.click("#own-next");

  await expect(page.locator("#own-saved")).toBeVisible();
  await expect(page.locator("#own-state")).toHaveText("지금 쓰는 캐릭터예요.");
  const s = await saved(page);
  expect(s.character).toBe("duck");
  expect(s.picture).toMatchObject({ on: true, color: "#8f86c9", ears: "floppy", deco: "bow" });
  const [cx, cy, rx, ry] = s.picture.region;
  expect(cx).toBeCloseTo(0.55, 1);
  expect(cy).toBeCloseTo(0.52, 1);
  expect(rx).toBeLessThan(0.4);
  expect(ry).toBeLessThan(0.4);
  await expect.poll(() => worn(page)).toMatchObject({ ears: "floppy", face: false });
  await expect(page.locator("#tiles [aria-checked=true]")).toHaveCount(0);
});

test("a cut-out by the system, which can be turned off", async ({ page }) => {
  await open(page);
  await systemCuts(page);
  await panel(page);
  await choose(page, await photo(page));
  await step(page, 2);
  await expect(page.locator("#own-title")).toHaveText("이렇게 오렸어요");
  await expect(page.locator("#own-note")).toBeHidden();
  const corner = () =>
    page.evaluate(() => {
      const c = document.querySelector("#own-crop");
      return c.getContext("2d").getImageData(2, c.height - 3, 1, 1).data[2];
    });
  const off = await corner(); // only the shade over what is left out
  await page.click('[data-own-bg="on"]');
  await expect(page.locator("#own-title")).toHaveText("남길 부분을 골라요");
  expect(await corner()).toBeGreaterThan(off + 50); // the blue background is back
  await page.click('[data-own-bg="off"]');
  await expect(page.locator("#own-title")).toHaveText("이렇게 오렸어요");
});

test("a see-through PNG is used as it is, without asking the system", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.__cut = () => {
      window.__asked = true;
    };
  });
  await panel(page);
  await choose(page, await photo(page, { clear: true }));
  await step(page, 2);
  await expect(page.locator("#own-note")).toBeHidden();
  await expect(page.locator("#own-bg")).toBeHidden();
  expect(await page.evaluate(() => window.__asked)).toBeUndefined();
});

test("a circle with nothing in it does not go on", async ({ page }) => {
  await open(page);
  await systemCuts(page);
  await panel(page);
  await choose(page, await photo(page));
  await step(page, 2);
  await page.focus("#own-crop");
  for (let i = 0; i < 40; i++) await page.keyboard.press("Shift+ArrowLeft");
  for (let i = 0; i < 40; i++) await page.keyboard.press("Shift+ArrowDown");
  for (let i = 0; i < 50; i++) await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < 50; i++) await page.keyboard.press("ArrowUp");
  await page.click("#own-next");
  await expect(page.locator("#own-note")).toContainText("동그라미 안에 아무것도 없어요");
  await step(page, 2);
});

test("giving up, or shutting the panel, brings the old character back", async ({ page }) => {
  await open(page);
  await panel(page);
  await choose(page, await photo(page));
  await step(page, 2);
  await page.click("#own-next");
  await expect.poll(() => worn(page)).not.toBeNull();
  await page.click("#own-cancel");
  await expect(page.locator("#own-start")).toBeVisible();
  await expect.poll(() => worn(page)).toBeNull();

  await choose(page, await photo(page));
  await step(page, 2);
  await page.click("#own-next");
  await expect.poll(() => worn(page)).not.toBeNull();
  await page.click("#close-settings");
  await expect.poll(() => worn(page)).toBeNull();
  expect((await saved(page)).picture).toBeNull();
});

test("a picture saved by 1.4 comes on as a sticker, can be edited, left, taken again and deleted", async ({ page }) => {
  await open(page, "&pic&char=cat");
  await expect.poll(() => worn(page)).toMatchObject({ ears: "pointy", deco: "", face: false, body: "cat" });
  await panel(page);
  await expect(page.locator("#own-state")).toHaveText("지금 쓰는 캐릭터예요.");
  await expect(page.locator("#own-thumb")).toHaveAttribute("src", /^data:image\/png/);

  // Editing keeps the saved photo and its id.
  await page.click("#own-edit");
  await step(page, 2);
  await page.click("#own-next");
  await page.click("#own-next");
  await page.click('[data-own-deco="sprout"]');
  await page.click("#own-next");
  await page.click("#own-next");
  await expect(page.locator("#own-saved")).toBeVisible();
  expect((await saved(page)).picture).toMatchObject({ id: 1, on: true, deco: "sprout", ears: "pointy" });

  // An animal takes its place, and it stays saved.
  await page.click('[data-char="duck"]');
  await expect.poll(() => worn(page)).toBeNull();
  await expect(page.locator("#own-state")).toHaveText("저장해 둔 캐릭터예요.");
  await page.click("#own-use");
  await expect.poll(() => worn(page)).toMatchObject({ deco: "sprout" });

  await page.click("#own-delete");
  await expect(page.locator("#own-delete")).toHaveText("한 번 더 누르면 지워요");
  expect((await saved(page)).picture).not.toBeNull();
  await page.click("#own-delete");
  await expect(page.locator("#own-start")).toBeVisible();
  await expect.poll(() => worn(page)).toBeNull();
});

test("a saved character's colour, ears and extra change at once, without making it again", async ({ page }) => {
  await open(page, "&pic&char=cat");
  await panel(page);
  await expect(page.locator(".own-swatch")).toHaveCount(6);
  await page.evaluate(() => {
    const show = window.__stage.show;
    window.__left = 0;
    const leave = show.leave.bind(show);
    show.leave = (...a) => (window.__left++, leave(...a));
  });
  await page.click('.own-swatch[aria-label="색 4"]');
  await page.click('[data-own-ears="floppy"]');
  await page.click('[data-own-deco="bow"]');
  await expect.poll(() => worn(page)).toMatchObject({ ears: "floppy", deco: "bow" });
  const now = (await saved(page)).picture;
  expect(now).toMatchObject({ id: 1, ears: "floppy", deco: "bow", on: true });
  expect(now.color).toBe("#8f86c9");
  expect((await saved(page)).character).toBe("cat");
  expect(await page.evaluate(() => window.__left)).toBe(0); // no keycap turning for the ears
  await expect(page.locator('[data-own-ears="floppy"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#own-thumb")).toHaveAttribute("src", /^data:image\/png/);

  // Making it anew: the same buttons are in the steps, not twice.
  await page.click("#own-edit");
  await expect(page.locator("[data-own-ears='floppy']")).toHaveCount(1);
  await expect(page.locator("#own-saved [data-own-ears]")).toHaveCount(0);
  await page.click("#own-cancel");
  await expect(page.locator("#own-saved [data-own-ears='floppy']")).toHaveCount(1);
  await expect(page.locator('.own-swatch[aria-label="색 4"]')).toHaveAttribute("aria-pressed", "true");
});

// A PNG of one grey colour, large in pixels and small in bytes.
function png(w, h) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([1, 0, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.alloc((Math.ceil(w / 8) + 1) * h))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("files that cannot be used say why", async ({ page }) => {
  await open(page);
  await panel(page);
  const says = async (buffer, name, text) => {
    await choose(page, buffer, name);
    await expect(page.locator("#own-note")).toHaveText(text);
    await expect(page.locator("#own-start")).toBeVisible();
  };
  await says(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "a.svg", /JPEG, PNG, WebP/);
  await says(Buffer.from("\x89PNG\r\n\x1a\nnot a picture", "latin1"), "broken.png", /열 수 없는 사진/);
  await says(Buffer.concat([await photo(page), Buffer.alloc(21 << 20)]), "heavy.png", /너무 커요/);
  await says(png(9000, 8000), "wide.png", /너무 커요/);
});

test("a photo turned by its EXIF orientation comes up right", async ({ page }) => {
  await open(page);
  await panel(page);
  const jpeg = await photo(page, { type: "image/jpeg" }); // 400 x 300
  // Orientation 6: to be shown turned a quarter to the right.
  const exif = Buffer.from(
    "ffe10022" + "457869660000" + "4d4d002a00000008" + "0001" + "011200030000000100060000" + "00000000",
    "hex",
  );
  await choose(page, Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]), "phone.jpg");
  await step(page, 2);
  expect(await page.locator("#own-crop").evaluate((c) => [c.width, c.height])).toEqual([300, 400]);
});

test("in English too", async ({ page }) => {
  await resize(page, 880, 740);
  await open(page);
  await page.goto("/?lang=en");
  await page.waitForFunction(() => !!window.__stage?.show?.ch);
  await panel(page);
  await expect(page.locator("#own-start")).toContainText("Your photo never leaves this computer.");
  await choose(page, await photo(page));
  await expect(page.locator("#own-title")).toHaveText("Pick the part to keep");
  await expect(page.locator("#own-next")).toHaveText("Looks good");
});

test("a photo keycap is no cat: no cat keycap on the way to it, and it never strikes back", async ({ page }) => {
  await open(page);
  // The dev panel's own button, on the duck.
  await page.evaluate(() => document.querySelector('#devpanel [data-act="counter"]').click());
  await expect(page.locator("#stage .pop.miss")).toBeAttached();
  await expect(page.locator("#stage .pop.claws")).toHaveCount(0);
  await page.evaluate(() => document.querySelector('#devpanel [data-act="reset"]').click());

  await panel(page);
  // Every frame of the change: the word on the spinning keycap, and the keycap's colour.
  await page.evaluate(() => {
    window.__caps = [];
    const look = () => {
      const { show } = window.__stage;
      if (show.cap.visible) window.__caps.push([show.capWord.visible, show.cap.material.color.getHexString()]);
      requestAnimationFrame(look);
    };
    look();
  });
  await choose(page, await photo(page));
  await page.click("#own-next");
  await expect.poll(() => worn(page)).toMatchObject({ ears: "none", body: "cat" });
  await expect.poll(() => page.evaluate(() => window.__stage.show.change.phase)).toBe("done");
  const caps = await page.evaluate(() => window.__caps);
  const color = await page.evaluate(() => window.__stage.show.ch.own.color.slice(1));
  expect(caps.length).toBeGreaterThan(0);
  expect(caps.filter(([word]) => word)).toEqual([]);
  expect(new Set(caps.map(([, c]) => c))).toEqual(new Set([color]));

  const outcome = await page.evaluate(() => {
    const { show } = window.__stage;
    const random = Math.random;
    Math.random = () => 0.05; // no critical, and inside the cat's share of counters
    const hit = show.brawl.hits.hit.bind(show.brawl.hits);
    let got;
    show.brawl.hits.hit = (...args) => (got = hit(...args));
    show.brawl.strike("hand", 0.2, 0, 100, 100);
    Math.random = random;
    return got.outcome;
  });
  expect(outcome).toBe("miss");
});

test("the ears only change the shape: no animal's word, and the chosen animal stays", async ({ page }) => {
  await open(page, "&pic&char=cat");
  await panel(page);
  const word = () =>
    page.evaluate(() => {
      const { legend } = window.__stage.show.ch;
      return legend.visible && legend.material.visible;
    });
  for (const ears of ["floppy", "none", "pointy"]) {
    await page.click(`[data-own-ears="${ears}"]`);
    await expect.poll(() => worn(page)).toMatchObject({ ears });
    expect(await word()).toBe(false);
    expect((await saved(page)).character).toBe("cat");
  }
  await page.click('[data-own-ears="floppy"]');
  await expect.poll(() => worn(page)).toMatchObject({ ears: "floppy" });
  await page.click('[data-own-ears="pointy"]');
  await expect.poll(() => worn(page)).toMatchObject({ ears: "pointy" });

  // Without the photo character, the animal that was picked is back.
  await page.click("#own-delete");
  await page.click("#own-delete");
  await expect.poll(() => worn(page)).toBeNull();
  expect((await saved(page)).character).toBe("cat");
  expect(await word()).toBe(true);
});

test("the menu bar panel shows the chosen character, the own one in its colour and with its ears", async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 96 });
  await page.goto("/panel.html?lang=ko&pic=1&char=cat");
  // How many pixels of the cap are green, are purple, and its mean colour; the sticker is neither green nor purple.
  const cap = () =>
    page.evaluate(() => {
      const c = document.querySelector("#stage canvas");
      const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
      let green = 0,
        purple = 0,
        n = 0;
      const mean = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 250) continue;
        const [r, g, b] = data.subarray(i, i + 3);
        green += g > r + 15 && g > b + 15;
        purple += r > g + 40 && b > g + 40;
        [r, g, b].forEach((v, j) => (mean[j] += v));
        n++;
      }
      return { green, purple, r: mean[0] / n, b: mean[2] / n, all: c.toDataURL() };
    });
  const chosen = (picture) =>
    page.evaluate((picture) => {
      const { settings, emit } = window.__mock;
      settings.picture = { ...settings.picture, ...picture };
      emit("settings-changed", { ...settings });
    }, picture);

  await expect(page.locator("#stage canvas")).toBeVisible();
  await chosen({ color: "#3b6623", ears: "floppy" });
  await expect(async () => expect((await cap()).green).toBeGreaterThan(2000)).toPass();
  await chosen({ color: "#aa22aa" });
  await expect(async () => {
    const { green, purple } = await cap();
    expect(purple).toBeGreaterThan(2000);
    expect(green).toBeLessThan(200);
  }).toPass();
  await page.waitForTimeout(600); // the fade to it is over
  const floppy = (await cap()).all;
  await chosen({ ears: "pointy" });
  await expect(async () => expect((await cap()).all).not.toBe(floppy)).toPass();

  await page.evaluate(() => {
    const { settings, emit } = window.__mock;
    emit("settings-changed", { ...settings, character: "dog", picture: { ...settings.picture, on: false } });
  });
  await expect(async () => {
    const { purple, r, b } = await cap();
    expect(purple).toBeLessThan(200);
    expect(r).toBeGreaterThan(b + 20); // the dog's cream
  }).toPass();
});
