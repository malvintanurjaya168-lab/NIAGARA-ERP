"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

const subscribe = () => () => {};
const getMounted = () => true;
const getServerMounted = () => false;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const TRANSITION_MS = 320;

/**
 * Light/dark toggle backed by next-themes (persisted in localStorage under
 * "theme", applied as the `.dark` class on <html> before hydration — no
 * flash). Triggers a scoped 300ms color transition via the
 * `theme-animating` class; skipped entirely under prefers-reduced-motion.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    subscribe,
    getMounted,
    getServerMounted,
  );

  const isDark = mounted && resolvedTheme === "dark";

  function handleToggle() {
    const reduce = window.matchMedia(REDUCED_MOTION_QUERY).matches;
    if (!reduce) {
      document.documentElement.classList.add("theme-animating");
      window.setTimeout(() => {
        document.documentElement.classList.remove("theme-animating");
      }, TRANSITION_MS);
    }
    setTheme(isDark ? "light" : "dark");
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={
        isDark ? "Beralih ke mode terang" : "Beralih ke mode gelap"
      }
      title={isDark ? "Mode terang" : "Mode gelap"}
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
    >
      {isDark ? (
        <Sun className="size-[18px]" />
      ) : (
        <Moon className="size-[18px]" />
      )}
      <span className="sr-only">
        {isDark ? "Mode gelap aktif" : "Mode terang aktif"}
      </span>
    </button>
  );
}
