"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

interface FadeInProps {
  children: React.ReactNode;
  className?: string;
  /** Stagger delay in seconds. Keep small — this is an entrance, not a queue. */
  delay?: number;
  /** Translate distance in px. Default 8 — subtle page-level entrance. */
  y?: number;
}

/**
 * Subtle entrance wrapper: opacity 0→1 with a small Y settle.
 * Transform/opacity only — never affects layout. Respects
 * prefers-reduced-motion (renders static).
 */
export function FadeIn({ children, className, delay = 0, y = 8 }: FadeInProps) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      className={cn(className)}
      initial={reduceMotion ? false : { opacity: 0, y }}
      animate={reduceMotion ? undefined : { opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
