import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * shadcn/ui class-name convention: conditional classes via clsx,
 * Tailwind conflicts resolved by tailwind-merge (last wins).
 * Watermelon UI components assume this exact helper at @/lib/utils.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Deterministic hex digest for run telemetry (display only). */
export function hexDigest(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const second = Math.imul(hash ^ value.length, 0x85ebca6b) >>> 0;
  return `0x${hash.toString(16).padStart(8, "0")}${second
    .toString(16)
    .padStart(8, "0")}`;
}
