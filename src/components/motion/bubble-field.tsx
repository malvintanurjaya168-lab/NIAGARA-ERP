"use client";

import { useEffect, useRef } from "react";

/**
 * Floating bubble field for the Login page — one full-viewport canvas,
 * rendered once via requestAnimationFrame. Bubbles drift upward/downward,
 * sway horizontally, pulse gently, and wrap smoothly at the edges.
 *
 * - ~14–30 particles on mobile, ~40–56 on desktop (area-scaled).
 * - Colors adapt to light/dark via a MutationObserver on <html class>.
 * - DPR capped at 1.5; pauses when the tab is hidden; draws a single
 *   static frame under prefers-reduced-motion.
 * - pointer-events-none, aria-hidden, fixed behind all content (z-[6],
 *   under the z-10 foreground wrappers).
 */

interface Bubble {
  x: number;
  y: number;
  r: number;
  /** vertical drift px/frame at 60fps (negative = rising) */
  vy: number;
  dir: 1 | -1;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
  highlight: boolean;
}

function palette(dark: boolean) {
  // [fill rgb, stroke rgb]
  return dark
    ? { fill: "157,217,198", stroke: "174,236,217" }
    : { fill: "22,143,130", stroke: "14,122,109" };
}

function makeBubble(w: number, h: number, rand: () => number): Bubble {
  const big = rand() < 0.1;
  return {
    x: rand() * w,
    y: rand() * h,
    r: big ? 4 + rand() * 2.4 : 1.2 + rand() * 2.6,
    vy: (0.08 + rand() * 0.3) * 1.15,
    dir: rand() < 0.72 ? -1 : 1, // mostly rising
    swayAmp: 5 + rand() * 13,
    swaySpeed: (0.25 + rand() * 0.9) * 1.15,
    phase: rand() * Math.PI * 2,
    alpha: 0.08 + rand() * 0.2,
    highlight: big || rand() < 0.12,
  };
}

export function BubbleField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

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
    const bubbles: Bubble[] = [];
    let raf = 0;
    let w = 0;
    let h = 0;
    let dark = document.documentElement.classList.contains("dark");
    let pal = palette(dark);
    let seed = 1234567;
    const rand = () => {
      // deterministic LCG — stable across resizes, no hydration concerns
      // (canvas is client-only anyway)
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };

    function targetCount() {
      const area = w * h;
      const per = w < 640 ? 34000 : 26000;
      return Math.max(w < 640 ? 14 : 38, Math.min(w < 640 ? 30 : 56, Math.round(area / per)));
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = targetCount();
      while (bubbles.length < want) bubbles.push(makeBubble(w, h, rand));
      if (bubbles.length > want) bubbles.length = want;
    }

    function draw(t: number, dt: number) {
      ctx.clearRect(0, 0, w, h);
      const k = dt / 16.667; // normalized to ~60fps step
      for (const b of bubbles) {
        if (!reduceMotion) {
          b.y += b.vy * b.dir * k;
          b.x += Math.sin((t / 1000) * b.swaySpeed + b.phase) * b.swayAmp * 0.012 * k;
          // soft wrap — enter/exit smoothly at edges
          if (b.y < -b.r - 4) {
            b.y = h + b.r + 4;
            b.x = rand() * w;
          } else if (b.y > h + b.r + 4) {
            b.y = -b.r - 4;
            b.x = rand() * w;
          }
          if (b.x < -b.r - 6) b.x = w + b.r + 6;
          else if (b.x > w + b.r + 6) b.x = -b.r - 6;
        }
        const pulse = reduceMotion ? 1 : 1 + Math.sin((t / 1000) * 0.9 + b.phase) * 0.07;
        const r = b.r * pulse;
        const a = b.alpha;
        // translucent body
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${pal.fill},${(a * 0.14).toFixed(3)})`;
        ctx.fill();
        // luminous edge
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(${pal.stroke},${(a * 0.42).toFixed(3)})`;
        ctx.stroke();
        // internal highlight on larger bubbles
        if (b.highlight && !reduceMotion) {
          ctx.beginPath();
          ctx.arc(b.x - r * 0.32, b.y - r * 0.36, r * 0.3, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,255,255,${(a * 0.5).toFixed(3)})`;
          ctx.fill();
        }
      }
    }

    let last = performance.now();
    function frame(now: number) {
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
      draw(performance.now(), 16.7); // one calm static frame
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
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[6] h-full w-full"
    />
  );
}
