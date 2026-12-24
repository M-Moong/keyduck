// Dev only: "모션 보기", a button for everything the character can show. main.ts loads it behind DEV_PANEL, so a
// release build has none of it. Nothing played here is recorded, and the marks stuck on here are not saved.
// It reaches into the stage's private fields on purpose, so the shipped code needs no hooks for it.
import "./dev-panel.css";
import type { CharId } from "./character/chars";
import { Hits, WEAPONS, type Outcome, type Weapon } from "./character/hit";
import { Mood, type Tier } from "./character/mood";
import { ASIDE, FIDGETS, MOTIONS, WALL_PLAYS, type MotionId } from "./character/motions";
import type { Marks } from "./character/marks";
import { COLLAPSES, type Blown } from "./character/rest";
import type { Show } from "./character/show";
import type { Stage } from "./character/stage";
import { STYLES } from "./character/strikes";
import { SWATS } from "./character/swat";
import * as wounds from "./character/wounds";

export interface DevHooks {
  stage: Stage;
  /** One keyboard down with its talk; false when the stage is not ready for it. */
  fall(care: number, boom: boolean): boolean;
  /** Stops the doctor's talk. */
  hush(): void;
  milestone(): void;
  /** Another character, on screen only. */
  wear(id: CharId): void;
  /** Back to counting or paused, as the app really is. */
  sync(): void;
  /** Nothing is recorded for this many milliseconds. */
  quiet(ms: number): void;
}

export interface Frames {
  frames: number;
  period: number;
  mean: number;
  fps: number;
  p95: number;
  late: number;
  work: number;
  worst: number;
}

type Inside = { show: Show | null; previewing: Blown | null; wake(): void };
type Act = [id: string, label: string, run: () => void];

const NAMES: Record<MotionId, string> = {
  blown: "", // the care scenes drive this one
  held: "들려서 버둥",
  wall: "벽에 기대앉기·빼꼼",
  hang: "매달리기",
  perch: "걸터앉기",
  corner: "구석에 찌그러지기",
  nook: "아래 구석 ㄴ자",
  ceil: "위 구석 ㄱ자",
  stroll: "혼자 걸어갔다 오기",
  glance: "혼자 두리번",
  reach: "혼자 기지개",
  bounce: "혼자 콩콩",
  balance: "키보드 머리에 이고 균형",
  slot: "키보드 속 키캡 되기",
  slide: "키보드 미끄럼틀",
  pluck: "키캡 만지작",
  mask: "키보드 안대 잠",
  pillow: "키보드 베개 잠",
  lookAbout: "구석: 둘러보기",
  lookUp: "구석: 올려다보기",
  kick: "구석: 다리 까딱까딱",
  leanStretch: "구석: 벽에 기대 기지개",
  peer: "구석: 벽 짚고 두리번",
  hug: "구석: 무릎 끌어안기",
  knock: "구석: 벽 톡톡",
  reseat: "구석: 일어나 고쳐 앉기",
  drop: "떨어지기",
  wallslam: "벽에 키보드 치기",
  wallClimb: "벽: 타기",
  wallKick: "벽: 차고 한 바퀴",
  wallHang: "벽: 매달리기",
  wallHangType: "매달린 채 치기",
  wallStand: "벽: 거꾸로 서기",
  wallPush: "벽: 밀기",
  wallSpy: "벽: 너머 구경",
  idle: "대기",
  sleep: "잠",
  rest: "귀엽게 앉기",
  game: "던지고 게임",
  nap: "드러누워 잠",
  phone: "휴대폰 보기",
  bleh: "메롱",
  bigyawn: "대왕 하품",
  wiggle: "엉덩이 씰룩",
  popcorn: "팝콘 구경",
  huff: "흥! 삐짐",
  tan: "선글라스 일광욕",
  hold: "안고 치기",
  sit: "앉아 치기",
  toe: "발끝",
  peck: "쪼기",
  bored: "지루함",
  lounge: "비스듬히 눕기",
  peep: "숨었다 내밀기",
  crane: "학 자세",
  stomp: "발 구르기",
  tramp: "트램펄린",
  dance: "춤",
  butt: "엉덩이",
  drum: "드럼",
  carry: "들고 치기",
  surf: "서핑",
  piano: "피아노",
  wheel: "옆돌기",
  smash: "내려치기",
  flop: "배치기",
  spin: "회전",
  butt2: "엉덩이 연타",
  juggle: "저글링",
  slam: "키보드 휘두르기",
  run: "달리기",
  headspin: "헤드스핀",
  mill: "풍차",
  rodeo: "로데오",
  pant: "헉헉",
  fan: "부채질",
  faceplant: "얼굴 박기",
  puddle: "녹아내림",
  timber: "통나무 쓰러짐",
  soul: "영혼 가출",
  crawl: "기어가기",
  overheat: "과열",
  beetle: "뒤집힘",
  balloon: "풍선",
  greet: "인사",
  down: "뻗음",
  gone: "다 뻗음 (부활 대기)",
  getup: "일어나기",
  cry: "울며 치기 (강아지)",
  strike: "파업 (오리)",
  guard: "삐짐 (고양이)",
  flip: "공중제비",
  trophy: "트로피",
  disco: "디스코",
};
const FIDGET_NAMES: Record<keyof typeof FIDGETS, string> = {
  stretch: "기지개",
  yawn: "하품",
  tilt: "갸웃",
  hop: "깡충",
  flap: "파닥",
  shake: "부르르",
  wash: "세수",
  peek: "엿보기",
  profile: "옆모습으로 먼 산",
  back: "뒤돌았다 흘끔",
  angle: "비스듬히 구경",
  squirm: "꼼지락",
  neck: "목 돌리고 으쓱",
  rub: "하품하고 눈 비비기",
  doze: "꾸벅 졸다 깜짝",
  wrists: "손목 풀기",
  scratch: "머리 긁적",
  hum: "앉아서 콧노래",
};
const CARE_NAMES = ["반창고", "얼음주머니", "붕대", "링거", "알약", "충전", "파스", "목욕", "죽", "공중 스트레칭"];
const WEAPON_NAMES: Record<Weapon, string> = {
  hand: "손바닥",
  hammer: "뿅망치",
  cap: "키캡",
  rubber: "고무 오리",
  plunger: "뚫어뻥",
};
const STYLE_NAMES: Record<string, string> = {
  cheek: "따귀",
  flick: "이마 딱밤",
  flurry: "연속 왕복",
  bonk: "내려찍기",
  sweep: "옆 휘두르기",
  rapid: "연타",
  lob: "던지기",
  fast: "직구",
  swing: "휘두르기",
  slap: "찰싹 따귀",
  slam: "머리 내리치기",
  jab: "뽁 붙였다 떼기",
  face: "얼굴에 뻑",
  yank: "붙여서 잡아끌기",
};
// Seconds that a motion without an end of its own is shown for, where five are not enough to see all of it.
const LONG: Partial<Record<MotionId, number>> = { nook: 26, ceil: 13, mask: 10, pillow: 8 };
// Keys a second that look like each kind of work.
const PACE: Record<Tier, number> = { slow: 500, normal: 200, fast: 100 };

export function mountDevPanel(h: DevHooks) {
  const { stage } = h;
  const inside = stage as unknown as Inside;
  let timers: number[] = [];
  let tool = stage.tool;
  let petting = false;
  // During a treatment: puts the stored marks back as they were before it, since it takes them all off.
  let aid: (() => void) | null = null;
  const endAid = () => aid?.();

  // While something plays, real typing and the real gauge stay out of it; a real rest still comes and goes.
  let playing = false;
  const keys = stage.keys.bind(stage);
  const rage = stage.rage.bind(stage);
  stage.keys = (n) => void (playing || keys(n));
  stage.rage = (heat, blown) => void ((playing && !blown && !inside.show?.blown) || rage(heat, blown));
  const brink = stage.brink.bind(stage);
  stage.brink = (next) => void (playing || brink(next));

  const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
  const every = (ms: number, fn: () => void) => {
    const id = window.setInterval(fn, ms);
    timers.push(id);
    return id;
  };
  const marksOf = (show: Show) => (show as unknown as { marks: Marks }).marks;
  const wear = (show: Show, list: wounds.Wound[]) => marksOf(show).set((show.marked = list));
  const saved = (show: Show) => wounds.load(localStorage, show.ch.id);

  // Frame times of the stage for `ms`: from one drawn frame to the next, against the page's own refresh (a bare
  // requestAnimationFrame beside it). `work` is the time spent inside a draw.
  function measure(ms: number) {
    return new Promise<Frames>((done) => {
      const show = inside.show!;
      const draw = show.draw;
      const drawn: number[] = [];
      const work: number[] = [];
      const beats: number[] = [];
      let raf = requestAnimationFrame(function beat(now) {
        beats.push(now);
        raf = requestAnimationFrame(beat);
      });
      show.draw = () => {
        const t = performance.now();
        draw.call(show);
        drawn.push(t);
        work.push(performance.now() - t);
      };
      window.setTimeout(() => {
        cancelAnimationFrame(raf);
        show.draw = draw;
        const gaps = (all: number[]) => all.slice(1).map((t, i) => t - all[i]);
        const at = (all: number[], q: number) => [...all].sort((a, b) => a - b)[Math.floor((all.length - 1) * q)] ?? 0;
        const frame = gaps(drawn);
        const period = at(gaps(beats), 0.5);
        const mean = frame.reduce((a, b) => a + b, 0) / (frame.length || 1);
        // Late against the rate it is drawn at: waiting, that is below the screen's.
        const usual = Math.max(period, at(frame, 0.5));
        done({
          frames: drawn.length,
          period,
          mean,
          fps: mean && 1000 / mean,
          p95: at(frame, 0.95),
          late: frame.filter((t) => t > usual * 1.5).length,
          work: at(work, 0.95),
          worst: at(work, 1),
        });
      }, ms);
    });
  }
  Object.assign(window, { __meter: measure });

  // While something plays, a badge names it; another button switches to that one at once, "원래대로" stops it.
  let pressed: HTMLButtonElement | null = null;
  function lock(b: HTMLButtonElement | null) {
    for (const x of document.querySelectorAll<HTMLButtonElement>("#devpanel section button")) {
      x.classList.toggle("playing", x === b);
    }
    const badge = document.querySelector<HTMLElement>("#devpanel-now")!;
    badge.hidden = !b;
    badge.textContent = b && `재생 중: ${b.textContent}`;
  }

  // What a knock-out would add to the marks is taken back.
  const keep = (show: Show) => {
    const before = saved(show);
    const worn = show.marked;
    const id = show.ch.id;
    aid = () => {
      aid = null;
      wounds.save(localStorage, id, before);
      wear(show, worn);
    };
  };

  // Drops whatever is being shown, so the next one starts at once. False during a real rest or before the 3D stage.
  function reset() {
    lock(null);
    const { show, previewing } = inside;
    if (!show || (show.blown && !previewing)) return false;
    timers.forEach(clearTimeout); // clears intervals as well
    timers = [];
    playing = false;
    h.hush();
    h.quiet(500);
    if (petting) {
      petting = false;
      show.pet.down = false;
      show.pet.point(show.pet.px, show.pet.py, false);
      stage.tool = tool;
    }
    if (previewing) previewing.until = 0;
    endAid();
    brink(null);
    stage.rage(0, null);
    show.brawl.reset();
    delete (show.brawl.hits as Partial<Hits>).hit;
    const mood = (show as unknown as { mood: Mood }).mood;
    delete (mood as Partial<Mood>).press;
    mood.reset();
    Object.assign(show, { due: [], fid: null });
    h.sync();
    show.home();
    inside.wake();
    return true;
  }

  // Plays for `ms`, unrecorded, and then it is itself again.
  function play(ms: number, run: (show: Show) => void) {
    if (!reset()) return;
    const show = inside.show!;
    h.quiet(ms + 500);
    stage.setRunning(true);
    playing = true;
    run(show);
    inside.wake();
    later(ms, reset);
    lock(pressed);
  }

  const typing = (ms: number, until: number) => {
    keys(1);
    const id = every(ms, () => keys(1));
    later(until, () => clearInterval(id)); // this one only: clearInterval would stop the way back as well
  };

  // The last keys before the burst: the gauge goes 95 to 99 with the ending settled, then it bursts, or (`stop`) the
  // keys stop just short of it.
  const nearly = (boom: boolean, care: number, stop: boolean) =>
    play(stop ? 7000 : 16_000, () => {
      brink({ boom, care });
      [95, 96, 97, 98, 99].forEach((heat, i) => later(i * 700, () => rage(heat, null)));
      typing(150, stop ? 2500 : 3800);
      if (!stop)
        later(3800, () => {
          h.fall(care, boom);
          brink(null);
        });
    });
  const BRINKS: [string, string, boolean, number][] = [
    ["charred", "펑", true, 0],
    ["balloon", "풍선", true, 1],
    ...COLLAPSES.map((id, i): [string, string, boolean, number] => [id, NAMES[id], false, i]),
  ];

  function motion(id: MotionId, variant?: number) {
    const m = MOTIONS[id];
    play((m.dur ?? LONG[id] ?? 5) * 1000, (show) => {
      const tier = m.group as Tier;
      if (!(tier in PACE)) return show.play(id, variant);
      // Working motions only last while keys come in, and the pace must not pick another one.
      const mood = (show as unknown as { mood: Mood }).mood;
      mood.press = (now) => (Mood.prototype.press.call(mood, now), (mood.tier = tier));
      mood.tier = tier;
      show.play(id, variant);
      typing(PACE[tier], 5000);
    });
  }

  // One blow with the outcome already decided; `daze` makes it the one that staggers or knocks out.
  function blow(
    show: Show,
    weapon: Weapon,
    outcome: Outcome = "hit",
    { x = 0.2, y = 0, daze, style }: { x?: number; y?: number; daze?: (h: Hits) => number; style?: string } = {},
  ) {
    const { hits } = show.brawl;
    hits.hit = (now, who) => {
      delete (hits as Partial<Hits>).hit;
      if (outcome === "counter" && who !== "cat") outcome = "miss"; // only a cat strikes back
      if (outcome === "miss" || outcome === "block" || outcome === "counter") return { outcome, combo: 0, ko: false };
      if (daze) hits.daze = daze(hits);
      const rolls = [outcome === "crit" ? 0 : 0.999, 0.999]; // the critical or not, then no dodge
      return Hits.prototype.hit.call(hits, now, who, () => rolls.shift()!);
    };
    const c = canvas();
    show.brawl.strike(weapon, x, y, c.clientWidth / 2, c.clientHeight / 2, style);
  }
  const canvas = () => document.querySelector<HTMLCanvasElement>("#stage canvas")!;

  const hit = (weapon: Weapon, outcome?: Outcome, opts?: Parameters<typeof blow>[3], ms = 2500) =>
    play(ms, (show) => blow(show, weapon, outcome, opts));
  const critNow = () => hit(stage.tool === "pet" ? "hand" : stage.tool, "crit", {}, 3500);
  const knockOut = (then?: (show: Show) => void, ms = 8000) =>
    play(ms, (show) => {
      keep(show);
      blow(show, "hammer", "hit", { y: 0.7, daze: (h) => h.koAt - 1 });
      then?.(show);
    });

  // The petting hand over the character, at a place given as in Show.locate.
  function stroke(x: number, y: number, ms = 3000) {
    const show = inside.show!;
    const c = canvas().getBoundingClientRect();
    const host = document.querySelector("#stage")!.getBoundingClientRect();
    const cx = host.x + host.width / 2 - c.x;
    const cy = host.y + host.height / 2 - c.y;
    const a = show.locate(cx, cy);
    const b = show.locate(cx + 20, cy + 20);
    if (!a || !b) return;
    const px = cx + ((x - a.x) * 20) / (b.x - a.x);
    const py = cy + ((y - a.y) * 20) / (b.y - a.y);
    if (!petting) tool = stage.tool;
    petting = true;
    stage.tool = "pet";
    let t = 0;
    const move = () => {
      show.pet.point(px + Math.sin((t += 0.3)) * 10, py, true);
      show.pet.down = true;
      inside.wake();
    };
    move();
    every(50, move);
    later(ms, () => {
      show.pet.down = false;
    });
  }

  function addMarks(n: number) {
    const show = inside.show;
    if (!show) return;
    let list = show.marked;
    for (let i = 0; i < n; i++) list = wounds.add(list, [0, 1, 2, 6][list.length % 4]); // one of each kind in turn
    wear(show, list);
    inside.wake();
  }

  // A treatment as the button sends it (or one way of self-care), over marks not saved: nothing is recorded, and they
  // come back.
  function treat(how: "kit" | "ambulance" | "revive" | number) {
    if (!reset()) return;
    const show = inside.show!;
    const need = how === "revive" ? wounds.SPOTS.length : how === "ambulance" ? wounds.AMBULANCE_AT : wounds.KIT_AT;
    if (show.marked.length < need) addMarks(need - show.marked.length);
    const before = saved(show);
    const id = show.ch.id;
    play(18_000, () =>
      how === "ambulance"
        ? stage.ambulance()
        : how === "revive"
          ? stage.revive()
          : stage.selfCare(how === "kit" ? undefined : how),
    );
    aid = () => {
      aid = null;
      wounds.save(localStorage, id, before);
    };
  }

  // The real kit button, over marks stuck on here: that round is not to be recorded either.
  document.querySelector(".arena")!.addEventListener(
    "click",
    (e) => {
      const { show } = inside;
      if (
        !show ||
        !(e.target as Element).closest("#kit") ||
        JSON.stringify(show.marked) === JSON.stringify(saved(show))
      )
        return;
      e.stopPropagation();
      const n = show.marked.length;
      treat(n >= wounds.SPOTS.length ? "revive" : n >= wounds.AMBULANCE_AT ? "ambulance" : "kit");
    },
    true,
  );

  // Other marks on the character, not saved.
  const stick =
    (list: (show: Show) => wounds.Wound[], more = 0) =>
    () => {
      const { show } = inside;
      if (!show) return;
      endAid();
      wear(show, list(show));
      addMarks(more);
      if (show.id === "gone" && !show.full) show.home();
      inside.wake();
    };

  // The hands' swelling at a step (kept like a real one: the ice treatment or "없애기" takes it off).
  const swell = (level: number) => {
    const { show } = inside;
    if (!show) return;
    (show as unknown as { setSwell(s: wounds.Swell): void }).setSwell({ level, at: Date.now(), dropped: false });
    inside.wake();
  };

  const motions = (...groups: string[]): Act[] =>
    (Object.keys(MOTIONS) as MotionId[])
      .filter(
        (id) => groups.includes(MOTIONS[id].group) && id !== "getup" && !ASIDE.includes(id) && !WALL_PLAYS.includes(id),
      )
      .map((id) => [`motion:${id}`, NAMES[id], () => motion(id)]);

  const groups: [string, Act[]][] = [
    ["타자: 느리게", motions("slow")],
    ["타자: 보통", motions("normal")],
    ["타자: 빠르게", motions("fast")],
    [
      "연타 · 열받음",
      [
        ...[30, 60, 85].map((heat): Act => [
          `heat:${heat}`,
          `게이지 ${heat}%`,
          () => play(8000, () => (rage(heat, null), typing(120, 4000))),
        ]),
        ["rush", "연타 후 헉헉", () => play(9000, () => (rage(70, null), typing(100, 3000)))],
        ...motions("pant"),
      ],
    ],
    ["쓰러짐 동작", motions("collapse")],
    ["일시정지", motions("paused")],
    [
      "대기 · 쉬기",
      [
        ...motions("idle", "greet", "held"),
        ...(Object.keys(FIDGETS) as (keyof typeof FIDGETS)[]).map((k): Act => [
          `fidget:${k}`,
          FIDGET_NAMES[k],
          () =>
            play(FIDGETS[k].d * 1000 + 300, (show) => Object.assign(show, { fid: { ...FIDGETS[k], t: 0, side: 1 } })),
        ]),
        ["stir", "클릭에 출렁", () => play(1500, () => stage.stir(2.4))],
      ],
    ],
    [
      "구석 · 옆벽",
      ([1, -1] as const).flatMap((v) =>
        [...WALL_PLAYS, ...ASIDE].map((id): Act => [
          v > 0 ? `motion:${id}` : `motion:${id}:left`,
          `${NAMES[id].replace(/^(구석|벽): /, "")} (${v > 0 ? "오른쪽" : "왼쪽"})`,
          () => motion(id, v),
        ]),
      ),
    ],
    [
      "타격",
      [
        ...WEAPONS.flatMap((w): Act[] => [
          [`hit:${w}`, WEAPON_NAMES[w], () => hit(w)],
          [`crit:${w}`, `${WEAPON_NAMES[w]} 치명타`, () => hit(w, "crit", {}, 3500)],
        ]),
        [
          "combo",
          "콤보 8연타",
          () =>
            play(5000, (show) => {
              for (let i = 0; i < 8; i++) later(i * 220, () => blow(show, "hand", "hit", { x: i % 2 ? 0.5 : -0.5 }));
            }),
        ],
        ["bruise", "몸에 멍", () => hit("hand", "crit", { y: -0.3 }, 6000)],
        [
          "typinghit",
          "타자 중 맞고 울기",
          () => play(4500, (show) => (typing(150, 3500), later(300, () => blow(show, "hand")))),
        ],
        ["dizzy:wobbly", "비틀비틀", () => hit("hand", "hit", { daze: (h) => h.wobblyAt - 1 })],
        ["dizzy:stars", "별 보임", () => hit("hand", "hit", { daze: (h) => h.starsAt - 1 })],
        ["miss", "피하기 (MISS)", () => hit("hand", "miss")],
        ["block", "막기 (고양이)", () => hit("hand", "block")],
        ...["냥펀치", "새침", "솜방망이"].map((name, i): Act => [
          `counter:${SWATS[i]}`,
          `반격 · ${name} (고양이)`,
          () => play(2500, (show) => ((show.brawl.swats = i), blow(show, "hand", "counter"))),
        ]),
      ],
    ],
    ["크리티컬", [["critnow", "크리티컬 바로 일으키기", critNow]]],
    [
      "타격 방식",
      WEAPONS.flatMap((w) =>
        STYLES[w].map((s): Act => [
          `style:${w}:${s.id}`,
          `${WEAPON_NAMES[w]} · ${STYLE_NAMES[s.id]}`,
          () => hit(w, "hit", { style: s.id, y: s.at[0] === "head" ? 0.7 : 0, x: 0.5 }),
        ]),
      ),
    ],
    [
      "마우스 다운",
      [
        ["ko", "마우스 다운 (5초 눕기)", () => knockOut()],
        [
          "kick",
          "누운 채 툭툭 차기",
          () => knockOut((show) => [1500, 2300, 3100].forEach((at) => later(at, () => blow(show, "hand")))),
        ],
        ...[0, 1, 2].map((v): Act => [`getup:${v}`, `일어나기 ${v + 1}`, () => motion("getup", v)]),
        ...motions("hurt").filter(([id]) => id !== "motion:down" && id !== "motion:gone"),
      ],
    ],
    [
      "쓰다듬기",
      [
        ["pet:head", "머리", () => play(4000, () => stroke(0, 0.7))],
        ["pet:cheek", "볼", () => play(4000, () => stroke(0.6, 0))],
        ["pet:belly", "배", () => play(4000, () => stroke(0, -0.7))],
        ["pet:long", "오래 (녹아내림)", () => play(11_000, () => stroke(0, 0.7, 10_000))],
        ["pet:makeup", "맞은 뒤 화해", () => knockOut(() => later(1500, () => stroke(0, 0.7)), 6000)],
      ],
    ],
    [
      "터지기 직전 (95% → 터짐)",
      BRINKS.map(([key, name, boom, care]): Act => [`brink:${key}`, name, () => nearly(boom, care, false)]),
    ],
    [
      "직전에 멈춤",
      BRINKS.map(([key, name, boom, care]): Act => [`brinkstop:${key}`, name, () => nearly(boom, care, true)]),
    ],
    [
      "키보드 다운 (10초 눕기)",
      [["boom", true, 0] as const, ...COLLAPSES.map((id, i) => [String(i), false, i, id] as const)].map(
        ([key, boom, care, id]): Act => [
          `fall:${key}`,
          boom ? "키보드 다운(펑)" : `키보드 다운(방전) ${NAMES[id!]}`,
          () => {
            if (!reset()) return;
            stage.setRunning(true);
            // The stage ends the scene by itself after ten seconds, and it gets up.
            if (!h.fall(care, boom)) return;
            later(13_000, reset);
            lock(pressed);
          },
        ],
      ),
    ],
    [
      "손 부음",
      [
        ...[1, 2, 3, 4, 0].map((level): Act => [
          `swell:${level}`,
          level ? `${level}단계` : "없애기",
          () => swell(level),
        ]),
      ],
    ],
    [
      "상처 · 치료 · 부활",
      [
        ["marks:1", "상처 +1", stick((show) => show.marked, 1)],
        ["marks:5", "상처 5개 (상자 등장)", stick(() => [], 5)],
        ["marks:10", "상처 10개 (앰뷸런스)", stick(() => [], 10)],
        ["marks:all", "온몸 12개 (부활 대기)", stick((show) => show.marked, wounds.SPOTS.length)],
        ["heal", "구급상자 자가 치료", () => treat("kit")],
        ...CARE_NAMES.map((name, care): Act => [`care:${care}`, `치료: ${name}`, () => treat(care)]),
        ["ambulance", "앰뷸런스 진료", () => treat("ambulance")],
        ...motions("hurt").filter(([id]) => id === "motion:gone"),
        ["revive", "부활", () => treat("revive")],
        ["marks:0", "모두 떼기", stick(() => [])],
        ["marks:saved", "저장된 상처로", stick(saved)],
      ],
    ],
    [
      "연출 · 캐릭터",
      [
        ...(["duck", "dog", "cat"] as const).map((id, i): Act => [
          `char:${id}`,
          `${["오리", "강아지", "고양이"][i]}로 바꾸기`,
          () => reset() && h.wear(id),
        ]),
        ["twirl", "얼굴 바꿀 때 빙글", () => play(1500, (show) => show.twirl(() => {}))],
        ["milestone", "마일스톤 축하·토스트", () => play(4500, () => h.milestone())],
        ...motions("party"),
      ],
    ],
  ];

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") =>
    Object.assign(document.createElement(tag), { textContent: text });
  const panel = el("footer");
  panel.id = "devpanel";
  const bar = el("div");
  const stop = el("button", "■ 원래대로");
  stop.type = "button";
  stop.dataset.act = "reset";
  stop.addEventListener("click", reset);
  const meter = el("button", "프레임 측정 (5초)");
  const result = el("output");
  meter.type = "button";
  meter.id = "meter";
  meter.addEventListener("click", () => {
    if (!inside.show) return;
    meter.disabled = true;
    result.textContent = "측정 중…";
    void measure(5000).then((f) => {
      meter.disabled = false;
      result.textContent = `평균 ${f.mean.toFixed(1)}ms · p95 ${f.p95.toFixed(1)}ms · ${f.fps.toFixed(0)}fps · 밀린 ${f.late}/${f.frames} (주사 ${f.period.toFixed(1)}ms)`;
    });
  });
  const mode = el("strong", "🛠 개발 모드 · 배포 앱에는 없는 화면");
  const badge = el("span");
  badge.id = "devpanel-now";
  badge.setAttribute("role", "status");
  badge.hidden = true;
  bar.append(mode, el("h2", "모션 보기"), stop, badge, meter, result);
  panel.append(bar);
  for (const [title, acts] of groups) {
    const group = el("section");
    const list = el("div");
    for (const [id, label, run] of acts) {
      const b = el("button", label);
      b.type = "button";
      b.dataset.act = id;
      b.addEventListener("click", () => {
        pressed = b;
        run();
      });
      list.append(b);
    }
    group.append(el("h3", title), list);
    panel.append(group);
  }
  document.body.append(panel);
}
