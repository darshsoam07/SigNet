"use client";

import * as React from "react";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+/<>[]";

export interface KineticHeadlineProps {
  text?: string;
  className?: string;
  durationMs?: number;
}

export function KineticHeadline({
  text = "Eight DevOps specialists. One supervisor. Zero unapproved changes.",
  className = "",
  durationMs = 950,
}: KineticHeadlineProps) {
  const [rendered, setRendered] = React.useState(text);

  React.useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    let frameId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const progress = Math.min((now - start) / durationMs, 1);
      const lockedChars = Math.floor(progress * text.length);

      let next = "";
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === " " || ch === "." || i < lockedChars) {
          next += ch;
        } else {
          const idx = Math.floor((now * 0.04 + i * 7) % GLYPHS.length);
          next += GLYPHS[idx];
        }
      }

      setRendered(next);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setRendered(text);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [text, durationMs]);

  return (
    <h1 className={className} aria-label={text}>
      <span aria-hidden="true">{rendered}</span>
    </h1>
  );
}
