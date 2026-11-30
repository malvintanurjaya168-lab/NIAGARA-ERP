"use client";

import { useEffect, useRef, useState } from "react";
import { animate } from "animejs";
import { LogoMark } from "@/components/brand/logo";

const STORAGE_KEY = "niagara:intro-seen";

/**
 * One-time-per-tab-session branded intro shown on the first entry to the
 * site. Purely visual — it never gates rendering of the destination page
 * (children are already mounted underneath) and never touches auth.
 *
 * - Anime.js owns the intro timeline (logo reveal, wordmark, sweep).
 * - The overlay fades out via animejs as well; Motion is not needed here.
 * - prefers-reduced-motion: static brand shown briefly, then removed.
 * - sessionStorage is only read inside useEffect — no SSR/hydration issues.
 */
export function WelcomeIntro() {
  const [phase, setPhase] = useState<"hidden" | "intro" | "done">("hidden");
  const rootRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const wordmarkRef = useRef<HTMLParagraphElement>(null);
  const subtitleRef = useRef<HTMLParagraphElement>(null);
  const loadingRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const waveRef = useRef<SVGSVGElement>(null);

  // Decide once per tab session whether the intro should play.
  // Deferred to a microtask so setState never runs synchronously in the
  // effect body (react-hooks/set-state-in-effect) — one frame of delay is
  // imperceptible and avoids hydration mismatches entirely.
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        if (window.sessionStorage.getItem(STORAGE_KEY) === "1") {
          // Returning tab session — the pre-hydration gate script already
          // set data-intro="done"; this is just a safety net.
          document.documentElement.setAttribute("data-intro", "done");
          setPhase("done");
          return;
        }
        window.sessionStorage.setItem(STORAGE_KEY, "1");
      } catch {
        // Storage unavailable (private mode) — still show the intro once.
      }
      setPhase("intro");
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (phase !== "intro" || !rootRef.current) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduce) {
      // Static brand for a brief moment, then a quick fade.
      const t = window.setTimeout(() => {
        // Reveal the destination as the overlay fades — the gate flips
        // here so page + splash swap happens under the fading intro.
        document.documentElement.setAttribute("data-intro", "done");
        animate(rootRef.current!, {
          opacity: [1, 0],
          duration: 220,
          ease: "easeInQuad",
          onComplete: () => setPhase("done"),
        });
      }, 350);
      return () => window.clearTimeout(t);
    }

    const scopeCleanups: Array<() => void> = [];

    // Stage 1+2: logo mark, wordmark, subtitle reveal.
    const track = (anim: { revert: () => unknown }) =>
      scopeCleanups.push(() => anim.revert());

    // Stage 1+2: logo mark, wordmark, subtitle reveal.
    if (logoRef.current) {
      track(
        animate(logoRef.current, {
          opacity: [0, 1],
          scale: [0.9, 1],
          duration: 620,
          ease: "outExpo",
        }),
      );
    }
    if (wordmarkRef.current) {
      track(
        animate(wordmarkRef.current, {
          opacity: [0, 1],
          translateY: [10, 0],
          duration: 520,
          delay: 320,
          ease: "outExpo",
        }),
      );
    }
    if (subtitleRef.current) {
      track(
        animate(subtitleRef.current, {
          opacity: [0, 1],
          translateY: [8, 0],
          duration: 460,
          delay: 520,
          ease: "outExpo",
        }),
      );
    }
    // Decorative wave drifts gently behind the brand.
    if (waveRef.current) {
      track(
        animate(waveRef.current, {
          translateX: ["-3%", "3%"],
          duration: 5200,
          alternate: true,
          loop: true,
          ease: "inOutSine",
        }),
      );
    }
    // Stage 3: loading message + indeterminate sweep.
    if (loadingRef.current) {
      track(
        animate(loadingRef.current, {
          opacity: [0, 1],
          translateY: [6, 0],
          duration: 420,
          delay: 900,
          ease: "outQuad",
        }),
      );
    }
    if (barRef.current) {
      track(
        animate(barRef.current, {
          translateX: ["-120%", "320%"],
          duration: 1100,
          delay: 1050,
          loop: true,
          ease: "inOutSine",
        }),
      );
    }
    // Stage 4: fade the whole overlay out — destination page is already
    // mounted underneath, so there is no white flash or remount.
    const exit = window.setTimeout(() => {
      // Reveal the destination as the overlay fades — flips the pre-paint
      // gate so the page unhides and the static splash disappears while
      // the animated intro is still covering the swap.
      document.documentElement.setAttribute("data-intro", "done");
      animate(rootRef.current!, {
        opacity: [1, 0],
        duration: 480,
        ease: "inQuad",
        onComplete: () => setPhase("done"),
      });
    }, 2100);

    return () => {
      window.clearTimeout(exit);
      scopeCleanups.forEach((revert) => revert());
    };
  }, [phase]);

  if (phase !== "intro") return null;

  return (
    <div
      ref={rootRef}
      role="status"
      aria-label="Memuat NIAGARA ERP"
      className="fixed inset-0 z-[200] flex items-center justify-center overflow-hidden bg-[#0B2929]"
    >
      {/* Soft teal depth — static gradient, no JS cost. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(60% 55% at 20% 15%, rgb(101 201 174 / 0.22) 0%, transparent 60%)," +
            "radial-gradient(55% 50% at 85% 80%, rgb(22 143 130 / 0.20) 0%, transparent 62%)," +
            "linear-gradient(180deg, #0B2929 0%, #0E3132 100%)",
        }}
      />
      {/* Decorative wave — same paths as the login panel, drifting slowly. */}
      <svg
        ref={waveRef}
        aria-hidden
        viewBox="0 0 800 220"
        className="pointer-events-none absolute -bottom-6 left-0 w-[110%] text-brand/25"
      >
        <path
          d="M0 150 C 120 90, 220 210, 340 150 S 560 90, 680 150 S 900 210, 1000 150"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M0 180 C 120 120, 220 240, 340 180 S 560 120, 680 180 S 900 240, 1000 180"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          opacity="0.55"
        />
      </svg>

      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        <div ref={logoRef} style={{ opacity: 0 }}>
          <LogoMark size={72} />
        </div>
        <p
          ref={wordmarkRef}
          style={{ opacity: 0 }}
          className="mt-6 text-2xl font-semibold tracking-[0.32em] text-white"
        >
          NIAGARA
        </p>
        <p
          ref={subtitleRef}
          style={{ opacity: 0 }}
          className="mt-2 text-[10px] font-medium uppercase tracking-[0.34em] text-brand-mint"
        >
          Enterprise Resource Planning
        </p>
        <div ref={loadingRef} style={{ opacity: 0 }} className="mt-10 w-44">
          <p className="text-[12px] text-white/60">Menyiapkan ruang kerja…</p>
          <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-white/10">
            <div
              ref={barRef}
              className="h-full w-1/3 rounded-full bg-brand-mint/80"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
