import type { CSSProperties } from "react";
import { SAKURA_CENTER_RADIUS, SAKURA_PATH_FULL } from "./sakura-paths";
import { SakuraMark } from "./sakura-mark";

type BranchVariant = "corner" | "arch" | "sprig";

type Blossom = {
  x: number;
  y: number;
  scale: number;
  delay: number;
  tone?: "rose" | "pale" | "deep";
};

type BranchShape = {
  viewBox: string;
  paths: string[];
  blossoms: Blossom[];
  buds: Array<[number, number, number]>;
};

const BRANCHES: Record<BranchVariant, BranchShape> = {
  corner: {
    viewBox: "0 0 640 520",
    paths: [
      "M-24 548 C92 450 128 322 260 252 C358 200 456 190 552 92 C588 56 610 26 662 -18",
      "M286 240 C334 264 380 288 424 302",
      "M424 186 C444 142 468 116 506 94",
      "M206 318 C232 342 250 384 258 430",
      "M506 94 C526 78 540 66 558 54",
    ],
    blossoms: [
      { x: 286, y: 238, scale: 0.19, delay: 0.25 },
      { x: 424, y: 186, scale: 0.16, delay: 0.5, tone: "pale" },
      { x: 506, y: 94, scale: 0.17, delay: 0.75, tone: "deep" },
      { x: 258, y: 430, scale: 0.13, delay: 0.95, tone: "pale" },
      { x: 424, y: 302, scale: 0.1, delay: 1.15, tone: "deep" },
    ],
    buds: [
      [558, 54, 7],
      [206, 318, 6],
      [334, 264, 5],
    ],
  },
  arch: {
    viewBox: "0 0 900 620",
    paths: [
      "M-50 680 C104 508 158 270 318 168 C426 99 540 96 636 152 C742 214 792 388 960 510",
      "M330 164 C292 116 276 76 278 28",
      "M438 120 C436 74 448 42 470 10",
      "M636 152 C674 116 704 94 748 78",
      "M748 238 C790 258 824 284 852 316",
      "M220 286 C182 318 158 354 144 398",
    ],
    blossoms: [
      { x: 330, y: 164, scale: 0.18, delay: 0.3 },
      { x: 438, y: 120, scale: 0.15, delay: 0.52, tone: "pale" },
      { x: 636, y: 152, scale: 0.17, delay: 0.74, tone: "deep" },
      { x: 748, y: 238, scale: 0.13, delay: 0.96, tone: "pale" },
      { x: 220, y: 286, scale: 0.14, delay: 1.12 },
      { x: 278, y: 28, scale: 0.12, delay: 1.3, tone: "deep" },
    ],
    buds: [
      [470, 10, 7],
      [748, 78, 6],
      [852, 316, 6],
      [144, 398, 5],
    ],
  },
  sprig: {
    viewBox: "0 0 360 280",
    paths: [
      "M-16 298 C62 246 88 180 146 146 C204 112 260 104 330 42",
      "M166 132 C196 142 222 160 244 184",
      "M250 104 C264 84 282 70 304 60",
      "M116 180 C104 204 100 228 102 252",
    ],
    blossoms: [
      { x: 166, y: 132, scale: 0.22, delay: 0.2 },
      { x: 250, y: 104, scale: 0.18, delay: 0.45, tone: "pale" },
      { x: 116, y: 180, scale: 0.14, delay: 0.7, tone: "deep" },
      { x: 244, y: 184, scale: 0.11, delay: 0.9, tone: "pale" },
    ],
    buds: [
      [304, 60, 7],
      [330, 42, 5],
      [102, 252, 5],
    ],
  },
};

function SakuraBloom({ x, y, scale, delay, tone = "rose" }: Blossom) {
  return <g className={`sakura-bloom sakura-bloom-${tone}`} style={{ "--bloom-delay": `${delay}s` } as CSSProperties}>
    <g transform={`translate(${x} ${y}) scale(${scale}) translate(-256 -256)`}>
      <path d={SAKURA_PATH_FULL} fill="currentColor" />
      <circle cx="256" cy="256" r={SAKURA_CENTER_RADIUS} fill="var(--signal)" />
    </g>
  </g>;
}

export function SakuraBranch({ variant = "corner", className = "" }: { variant?: BranchVariant; className?: string }) {
  const shape = BRANCHES[variant];
  return <svg viewBox={shape.viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden className={`sakura-branch sakura-branch-${variant} ${className}`}>
    <g className="sakura-branch-sway">
      {shape.paths.map((path, index) => <path key={index} className="sakura-branch-line" d={path} pathLength={1} style={{ "--branch-index": index } as CSSProperties} />)}
      {shape.buds.map(([cx, cy, r], index) => <circle key={index} className="sakura-bud" cx={cx} cy={cy} r={r} style={{ "--bud-index": index } as CSSProperties} />)}
      {shape.blossoms.map((blossom, index) => <SakuraBloom key={index} {...blossom} />)}
    </g>
  </svg>;
}

export function SakuraLantern({ className = "" }: { className?: string }) {
  return <svg viewBox="0 0 120 220" aria-hidden className={`sakura-lantern ${className}`}>
    <path className="sakura-lantern-cord" d="M60 0V32" />
    <circle className="sakura-lantern-glow" cx="60" cy="106" r="44" />
    <rect className="sakura-lantern-cap" x="42" y="28" width="36" height="8" rx="3" />
    <rect className="sakura-lantern-body" x="20" y="36" width="80" height="132" rx="28" />
    <path className="sakura-lantern-rib" d="M42 45V159M60 40V164M78 45V159" />
    <rect className="sakura-lantern-cap" x="42" y="164" width="36" height="8" rx="3" />
    <path className="sakura-lantern-cord" d="M60 172V208" />
  </svg>;
}

const PETALS: Array<{ left: number; size: number; duration: number; delay: number; drift: number; opacity: number; spin: number; tone?: "pale" | "deep" }> = [
  { left: 5, size: 15, duration: 19, delay: -3, drift: 5.5, opacity: 0.58, spin: 1 },
  { left: 12, size: 11, duration: 24, delay: -13, drift: 8, opacity: 0.44, spin: -1 },
  { left: 19, size: 17, duration: 21, delay: -7, drift: 6.5, opacity: 0.52, spin: 1, tone: "pale" },
  { left: 27, size: 12, duration: 17, delay: -16, drift: 4.5, opacity: 0.48, spin: -1 },
  { left: 34, size: 16, duration: 26, delay: -1, drift: 9, opacity: 0.46, spin: 1 },
  { left: 41, size: 10, duration: 22, delay: -11, drift: 6, opacity: 0.4, spin: -1, tone: "deep" },
  { left: 48, size: 13, duration: 18, delay: -6, drift: 5, opacity: 0.52, spin: 1 },
  { left: 55, size: 18, duration: 25, delay: -19, drift: 8.5, opacity: 0.5, spin: -1 },
  { left: 62, size: 11, duration: 20, delay: -9, drift: 7, opacity: 0.42, spin: 1, tone: "pale" },
  { left: 69, size: 15, duration: 23, delay: -2, drift: 5.5, opacity: 0.56, spin: -1 },
  { left: 76, size: 12, duration: 16, delay: -14, drift: 4, opacity: 0.44, spin: 1 },
  { left: 83, size: 17, duration: 27, delay: -5, drift: 9.5, opacity: 0.5, spin: -1, tone: "deep" },
  { left: 89, size: 10, duration: 21, delay: -18, drift: 6.5, opacity: 0.4, spin: 1 },
  { left: 94, size: 13, duration: 19, delay: -8, drift: 5, opacity: 0.48, spin: -1 },
  { left: 23, size: 9, duration: 15, delay: -12, drift: 4, opacity: 0.36, spin: 1, tone: "pale" },
  { left: 74, size: 9, duration: 28, delay: -21, drift: 10, opacity: 0.36, spin: -1 },
  { left: 15, size: 14, duration: 22, delay: -17, drift: 7.5, opacity: 0.5, spin: 1 },
  { left: 31, size: 10, duration: 18, delay: -4, drift: 5, opacity: 0.42, spin: -1, tone: "deep" },
  { left: 52, size: 12, duration: 25, delay: -10, drift: 8, opacity: 0.46, spin: 1, tone: "pale" },
  { left: 87, size: 14, duration: 23, delay: -15, drift: 6, opacity: 0.52, spin: -1 },
];

/** Deterministic falling petals: no random numbers, no client timers. */
export function SakuraPetalField({ count = PETALS.length, className = "" }: { count?: number; className?: string }) {
  return <div aria-hidden className={`sakura-petals ${className}`}>
    {PETALS.slice(0, count).map((petal, index) => <span
      key={index}
      className={`sakura-petal ${petal.tone ? `sakura-petal-${petal.tone}` : ""}`}
      style={{
        "--petal-left": `${petal.left}%`,
        "--petal-size": `${petal.size}px`,
        "--petal-duration": `${petal.duration}s`,
        "--petal-delay": `${petal.delay}s`,
        "--petal-drift": `${petal.drift}rem`,
        "--petal-opacity": petal.opacity,
        "--petal-spin": petal.spin,
      } as CSSProperties}
    >
      <svg viewBox="0 0 20 28" className="sakura-petal-shape" aria-hidden>
        <path d="M10 3.4C12 .8 15.6 .6 18 2.8c2.4 2.2 2 6.2-.4 9.8-2.4 3.4-5.2 6.4-7.6 8.6-2.4-2.2-5.2-5.2-7.6-8.6C0 9-.4 5 2 2.8 4.4.6 8 .8 10 3.4Z" fill="currentColor" />
      </svg>
    </span>)}
  </div>;
}

/** The app-wide living layer: two corner branches, petals, washi, lanterns. */
export function SakuraAtmosphere() {
  return <div className="sakura-atmosphere" aria-hidden data-testid="sakura-atmosphere">
    <div className="sakura-washi" />
    <SakuraBranch className="sakura-branch-tr" />
    <SakuraBranch className="sakura-branch-bl" />
    <SakuraPetalField />
    <SakuraLantern className="sakura-lantern-a" />
    <SakuraLantern className="sakura-lantern-b" />
  </div>;
}

/** The richer login scene: an arched branch framing the form, seal, lanterns. */
export function SakuraScene() {
  return <div className="sakura-scene" aria-hidden data-testid="sakura-scene">
    <div className="sakura-washi" />
    <SakuraBranch variant="arch" className="sakura-scene-branch" />
    <SakuraPetalField count={20} className="sakura-scene-petals" />
    <SakuraLantern className="sakura-scene-lantern-a" />
    <SakuraLantern className="sakura-scene-lantern-b" />
    <div className="sakura-seal"><SakuraMark className="size-full" /></div>
  </div>;
}

/** The small growing branch inside the Sessions empty state. */
export function SakuraEmptySprig() {
  return <div className="sakura-empty-scene" aria-hidden>
    <SakuraBranch variant="sprig" className="sakura-empty-branch" />
    <SakuraPetalField count={8} className="sakura-empty-petals" />
  </div>;
}
