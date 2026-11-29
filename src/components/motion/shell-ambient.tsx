"use client";

import { ConstellationField } from "./constellation-field";

/**
 * Authenticated-app backdrop: a floating constellation network rendered on
 * a single full-viewport canvas inside AppShell (fixed, -z-10 within the
 * shell's `isolate` stacking context — above the body background, below
 * all sidebar/topbar/content). The canvas engine lives in
 * ConstellationField; this wrapper only adds the soft radial gradient wash.
 */
export function ShellAmbient() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10"
      style={{
        background:
          "radial-gradient(60% 45% at 85% 0%, color-mix(in srgb, var(--primary) 7%, transparent) 0%, transparent 62%)," +
          "radial-gradient(50% 40% at 0% 100%, color-mix(in srgb, var(--primary) 5%, transparent) 0%, transparent 60%)",
      }}
    >
      <ConstellationField variant="app" />
    </div>
  );
}
