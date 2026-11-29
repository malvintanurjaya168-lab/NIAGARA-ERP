"use client";

import { useEffect, useRef } from "react";
import { createScope, animate } from "animejs";
import { cn } from "@/lib/utils";
import { ConstellationField } from "./constellation-field";

/**
 * Decorative ambient layers for the Login page. These elements are
 * aria-hidden, pointer-events-none, sit behind all content, and are
 * cleaned up on unmount. They never alter layout — pure overlay.
 *
 * Ownership split:
 *  - Anime.js: unified SVG wave timelines (one scope, reverted on unmount).
 *  - CSS: slow radial glow drift (cheap, GPU-friendly).
 *  - Canvas: BubbleField (separate component) for the particle field.
 *  - Motion: not used here — nothing interactive is animated.
 */

/** Slow teal radial glow. `side` picks the panel-appropriate tint/position. */
export function AmbientGlow({ side }: { side: "left" | "right" }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0",
        side === "left" ? "ambient-glow-left" : "ambient-glow-right",
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Unified login wave field                                            */
/* ------------------------------------------------------------------ */

/**
 * ONE coordinate system spanning the entire login viewport — the wave
 * paths cross the left/right panel boundary continuously because they are
 * single SVG paths in a single viewBox. The stroke/fill paint comes from a
 * horizontal linearGradient whose stops are CSS variables
 * (--wave-c0..c3 in globals.css): bright mint over the dark brand panel,
 * transitioning to deep teal (light theme) or bright mint (dark theme)
 * over the right panel. Geometry never changes at the boundary.
 *
 * The svg is `fixed inset-0` with preserveAspectRatio="xMidYMid slice", so
 * it always covers the viewport; paths extend past the viewBox edges so
 * cropping never produces a seam.
 */

const VB_W = 1600;
const VB_H = 900;

interface WaveLayer {
  d: string;
  fill: boolean;
  strokeWidth: number;
  /** Extra paint opacity on top of the gradient color. */
  opacity: number;
  /** Anime.js drift — units are viewBox units (px), deliberately large. */
  driftX: [number, number];
  driftY: [number, number];
  duration: number;
}

/**
 * Eleven layers: 3 soft filled silhouettes, 7 stroked crests/contours and
 * 1 translucent ribbon band. Baselines span the lower two-thirds plus a
 * few faint upper contours so the field feels distributed, not strip-like.
 */
const WAVE_LAYERS: WaveLayer[] = [
  // --- filled silhouettes (soft bodies, lowest visual weight) ---
  {
    d: "M-120 830 C 180 760, 420 880, 640 815 S 1080 720, 1300 800 S 1560 870, 1720 810 L1720 940 L-120 940 Z",
    fill: true,
    strokeWidth: 0,
    opacity: 0.09,
    driftX: [-70, 70],
    driftY: [-10, 10],
    duration: 12700,
  },
  {
    d: "M-120 880 C 220 810, 460 930, 700 860 S 1140 780, 1360 855 S 1580 915, 1720 865 L1720 940 L-120 940 Z",
    fill: true,
    strokeWidth: 0,
    opacity: 0.07,
    driftX: [55, -55],
    driftY: [-8, 8],
    duration: 10200,
  },
  {
    d: "M-120 700 C 200 640, 460 740, 720 690 S 1180 620, 1420 690 S 1620 745, 1720 705 L1720 790 C 1400 840, 1000 780, 700 815 S 200 860, -120 800 Z",
    fill: true,
    strokeWidth: 0,
    opacity: 0.055,
    driftX: [-45, 45],
    driftY: [-12, 12],
    duration: 9350,
  },
  // --- stroked crests / contours ---
  {
    d: "M-120 845 C 160 780, 400 890, 640 820 S 1100 730, 1320 815 S 1580 885, 1720 825",
    fill: false,
    strokeWidth: 1.1,
    opacity: 0.2,
    driftX: [-90, 90],
    driftY: [0, 0],
    duration: 7650,
  },
  {
    d: "M-120 795 C 200 720, 440 830, 680 765 S 1140 670, 1360 755 S 1600 830, 1720 775",
    fill: false,
    strokeWidth: 2,
    opacity: 0.34,
    driftX: [70, -70],
    driftY: [-6, 6],
    duration: 6450,
  },
  {
    d: "M-120 720 C 180 660, 420 760, 660 700 S 1120 615, 1340 700 S 1580 770, 1720 715",
    fill: false,
    strokeWidth: 1.4,
    opacity: 0.23,
    driftX: [-60, 60],
    driftY: [0, 0],
    duration: 8900,
  },
  {
    d: "M-120 640 C 220 575, 460 680, 700 615 S 1160 540, 1380 625 S 1600 695, 1720 640",
    fill: false,
    strokeWidth: 2.6,
    opacity: 0.28,
    driftX: [80, -80],
    driftY: [-8, 8],
    duration: 5750,
  },
  {
    d: "M-120 555 C 200 500, 440 595, 680 535 S 1140 465, 1360 545 S 1580 615, 1720 560",
    fill: false,
    strokeWidth: 1.5,
    opacity: 0.16,
    driftX: [-75, 75],
    driftY: [0, 0],
    duration: 7200,
  },
  {
    d: "M-120 860 C 240 800, 480 910, 740 845 S 1180 760, 1400 840 S 1620 905, 1720 855",
    fill: false,
    strokeWidth: 3,
    opacity: 0.31,
    driftX: [50, -50],
    driftY: [-5, 5],
    duration: 4950,
  },
  {
    d: "M-120 480 C 240 425, 480 525, 720 465 S 1180 395, 1400 475 S 1600 545, 1720 490",
    fill: false,
    strokeWidth: 1.2,
    opacity: 0.14,
    driftX: [-65, 65],
    driftY: [-10, 10],
    duration: 10600,
  },
  // --- translucent flowing ribbon (filled band between two curves) ---
  {
    d: "M-120 745 C 200 690, 440 790, 680 730 S 1140 660, 1360 735 S 1600 800, 1720 750 L1720 775 C 1400 830, 1000 765, 700 805 S 200 855, -120 795 Z",
    fill: true,
    strokeWidth: 0,
    opacity: 0.06,
    driftX: [60, -60],
    driftY: [-14, 14],
    duration: 8350,
  },
];

export function LoginWaveField() {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svgRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const scope = createScope({ root: svgRef.current }).add(() => {
      const paths = svgRef.current!.querySelectorAll("path.wave-layer");
      paths.forEach((path, i) => {
        const layer = WAVE_LAYERS[i];
        animate(path, {
          translateX: layer.driftX,
          translateY: layer.driftY,
          duration: layer.duration,
          alternate: true,
          loop: true,
          ease: "inOutSine",
        });
      });
    });
    return () => scope.revert();
  }, []);

  return (
    <svg
      ref={svgRef}
      aria-hidden
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none fixed inset-0 z-[5] h-full w-full"
    >
      <defs>
        {/* Horizontal gradient: mint over the dark left panel, transitioning
            to theme-aware teal/mint over the right panel. stop-color reads
            the --wave-c* CSS vars so light/dark switching is automatic. */}
        <linearGradient
          id="niagara-wave-grad"
          x1="0"
          y1="0"
          x2={VB_W}
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" style={{ stopColor: "var(--wave-c0)" }} />
          <stop offset="42%" style={{ stopColor: "var(--wave-c1)" }} />
          <stop offset="58%" style={{ stopColor: "var(--wave-c2)" }} />
          <stop offset="100%" style={{ stopColor: "var(--wave-c3)" }} />
        </linearGradient>
        {/* Readability mask: dims the wave band that sits behind the
            headline/description/features (left) and the login card +
            footer text (right), while keeping full strength near the top
            (logo zone) and bottom (decorative region). Vertical gradient
            in viewBox units — one mask for the whole unified field, so
            continuity across the panel split is preserved. */}
        <linearGradient
          id="niagara-wave-mask-grad"
          x1="0"
          y1="0"
          x2="0"
          y2={VB_H}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#fff" stopOpacity="1" />
          <stop offset="22%" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="36%" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="52%" stopColor="#fff" stopOpacity="0.3" />
          <stop offset="68%" stopColor="#fff" stopOpacity="0.88" />
          <stop offset="84%" stopColor="#fff" stopOpacity="1" />
          <stop offset="100%" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask
          id="niagara-wave-mask"
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width={VB_W}
          height={VB_H}
        >
          <rect
            x="0"
            y="0"
            width={VB_W}
            height={VB_H}
            fill="url(#niagara-wave-mask-grad)"
          />
        </mask>
      </defs>
      <g mask="url(#niagara-wave-mask)">
        {WAVE_LAYERS.map((layer, i) => (
        <path
          key={i}
          className="wave-layer"
          d={layer.d}
          fill={layer.fill ? "url(#niagara-wave-grad)" : "none"}
          stroke={layer.fill ? "none" : "url(#niagara-wave-grad)"}
          strokeWidth={layer.strokeWidth}
          fillOpacity={layer.fill ? layer.opacity : undefined}
          strokeOpacity={layer.fill ? undefined : layer.opacity}
        />
        ))}
      </g>
    </svg>
  );
}

/**
 * Moving ambient light inside the left brand panel — two broad radial
 * light sources drifting on independent 17s/23s CSS loops with gentle
 * opacity breathing. Decorative only: pointer-events-none, aria-hidden,
 * clipped to the panel by its overflow-hidden section, static under
 * prefers-reduced-motion.
 */
export function AmbientPanelLight() {
  return (
    <div aria-hidden className="pointer-events-none absolute -inset-[12%]">
      <div className="ambient-light-a absolute inset-0" />
      <div className="ambient-light-b absolute inset-0" />
    </div>
  );
}

/**
 * Constellation star field spanning the whole login viewport. Sits above
 * the panel surfaces and ambient light but below the unified wave field
 * (z-5), bubbles (z-6) and content (z-10). Theme-aware teal/mint nodes and
 * distance-faded links; static frame under prefers-reduced-motion.
 */
export function LoginConstellation() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[3]"
    >
      <ConstellationField variant="login" />
    </div>
  );
}
