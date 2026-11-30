"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared constellation/star-field canvas engine.
 *
 * - Nodes drift slowly with a gentle sinusoidal wander; a few larger
 *  "anchor" nodes twinkle.
 * - Each node connects to its nearest neighbors within LINK_DIST; line
 *  alpha falls off with distance, so the web forms and dissolves as the
 *  field drifts — constellation-like, never a dense mesh.
 * - Colors adapt to light/dark via a MutationObserver on <html class>.
 * - DPR capped at 1.5, pauses when the tab is hidden, single static frame
 *  under prefers-reduced-motion, all listeners/RAF cleaned up on unmount.
 *
 * `variant` tunes density/link distance per surface:
 *  - "app":   authenticated shell backdrop (denser field).
 *  - "login": login screen field (airier, spec ~35–55 nodes desktop).
 */

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  anchor: boolean;
  phase: number;
  wanderAmp: number;
  wanderSpeed: number;
}

const VARIANTS = {
  app: {
    // ~52–85 nodes desktop, ~26–42 mobile (area-scaled)
    density: (w: number, h: number) => {
      const area = w * h;
      const per = w < 640 ? 26000 : 19000;
      return Math.max(w < 640 ? 26 : 52, Math.min(w < 640 ? 42 : 85, Math.round(area / per)));
    },
    linkDist: 135,
  },
  login: {
    // ~35–55 nodes desktop, ~18–30 mobile
    density: (w: number, h: number) => {
      const area = w * h;
      const per = w < 640 ? 32000 : 24000;
      return Math.max(w < 640 ? 18 : 35, Math.min(w < 640 ? 30 : 55, Math.round(area / per)));
    },
    linkDist: 150,
  },
} as const;

const MAX_LINKS = 3;

function palette(dark: boolean) {
  return dark
    ? { node: "157,217,198", line: "157,217,198", boost: 1.25 }
    : { node: "22,143,130", line: "22,143,130", boost: 1 };
}

interface ConstellationFieldProps {
  variant?: keyof typeof VARIANTS;
  className?: string;
}

export function ConstellationField({
  variant = "app",
  className,
}: ConstellationFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cfg = VARIANTS[variant];

  useEffect(() => {
    const canvasEl = canvasRef.current;
    const ctxEl = canvasEl?.getContext("2d") ?? null;
    if (!canvasEl || !ctxEl) return;
    const canvas: HTMLCanvasElement = canvasEl;
    const ctx: CanvasRenderingContext2D = ctxEl;

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const nodes: Node[] = [];
    let raf = 0;
    let w = 0;
    let h = 0;
    let dark = document.documentElement.classList.contains("dark");
    let pal = palette(dark);
    let seed = 987654321;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };

    function targetCount() {
      return cfg.density(w, h);
    }

    function makeNode(): Node {
      const anchor = rand() < 0.14;
      const ang = rand() * Math.PI * 2;
      const speed = (0.04 + rand() * 0.16) * 1.15; // px/frame — slow drift
      return {
        x: rand() * w,
        y: rand() * h,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        r: anchor ? 2.2 + rand() * 1.1 : 0.9 + rand() * 1.1,
        anchor,
        phase: rand() * Math.PI * 2,
        wanderAmp: 6 + rand() * 14,
        wanderSpeed: (0.12 + rand() * 0.3) * 1.15,
      };
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = targetCount();
      while (nodes.length < want) nodes.push(makeNode());
      if (nodes.length > want) nodes.length = want;
    }

    function draw(t: number, dt: number) {
      const k = dt / 16.667;
      ctx.clearRect(0, 0, w, h);
      const sec = t / 1000;

      // positions (with wander offset applied at draw time)
      const px = nodes.map(
        (n) =>
          n.x +
          (reduceMotion ? 0 : Math.sin(sec * n.wanderSpeed + n.phase) * n.wanderAmp),
      );
      const py = nodes.map(
        (n) =>
          n.y +
          (reduceMotion
            ? 0
            : Math.cos(sec * n.wanderSpeed * 0.8 + n.phase * 1.7) *
              n.wanderAmp *
              0.7),
      );

      // connections — nearest MAX_LINKS neighbors within linkDist
      for (let i = 0; i < nodes.length; i++) {
        const dists: Array<[number, number]> = [];
        for (let j = 0; j < nodes.length; j++) {
          if (i === j) continue;
          const dx = px[j] - px[i];
          const dy = py[j] - py[i];
          const d2 = dx * dx + dy * dy;
          if (d2 < cfg.linkDist * cfg.linkDist) dists.push([d2, j]);
        }
        if (dists.length === 0) continue;
        dists.sort((a, b) => a[0] - b[0]);
        const limit = Math.min(MAX_LINKS, dists.length);
        for (let l = 0; l < limit; l++) {
          const j = dists[l][1];
          if (j < i) continue; // draw each pair once
          const d = Math.sqrt(dists[l][0]);
          const alpha = (1 - d / cfg.linkDist) * 0.32 * pal.boost;
          ctx.strokeStyle = `rgba(${pal.line},${alpha.toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px[i], py[i]);
          ctx.lineTo(px[j], py[j]);
          ctx.stroke();
        }
      }

      // nodes — soft outer glow + core; anchors twinkle slightly
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const tw = reduceMotion
          ? 1
          : 0.75 + 0.25 * Math.sin(sec * 0.8 + n.phase);
        const alpha = (n.anchor ? 0.85 : 0.55) * tw;
        const r = n.r * (n.anchor ? 1.15 : 1);

        ctx.beginPath();
        ctx.arc(px[i], py[i], r * 2.6, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${pal.node},${(alpha * 0.08).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(px[i], py[i], r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${pal.node},${alpha.toFixed(3)})`;
        ctx.fill();
      }

      if (!reduceMotion) {
        for (const n of nodes) {
          n.x += n.vx * k;
          n.y += n.vy * k;
          // wrap with margin so nodes never pop visibly
          const m = 30;
          if (n.x < -m) n.x = w + m;
          else if (n.x > w + m) n.x = -m;
          if (n.y < -m) n.y = h + m;
          else if (n.y > h + m) n.y = -m;
        }
      }
    }

    let last = performance.now();
    function frame(now: number) {
      if (document.hidden) {
        raf = 0;
        return;
      }
      const dt = Math.min(now - last, 50);
      last = now;
      draw(now, dt);
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (reduceMotion || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const themeObserver = new MutationObserver(() => {
      dark = document.documentElement.classList.contains("dark");
      pal = palette(dark);
      if (reduceMotion) draw(performance.now(), 16.7);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const ro = new ResizeObserver(() => {
      resize();
      if (reduceMotion) draw(performance.now(), 16.7);
    });
    ro.observe(canvas);
    resize();

    if (reduceMotion) {
      draw(performance.now(), 16.7);
    } else {
      start();
      document.addEventListener("visibilitychange", onVisibility);
    }

    return () => {
      stop();
      ro.disconnect();
      themeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cfg is a stable module-level lookup
  }, [variant]);

  return (
    <canvas ref={canvasRef} className={cn("block h-full w-full", className)} />
  );
}
