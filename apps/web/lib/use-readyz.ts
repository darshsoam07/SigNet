"use client";

import { useEffect, useState } from "react";

import { getReadyz, type ReadyzResponse } from "@/lib/api";

export type ReadyzState =
  | { kind: "checking" }
  | { kind: "ready"; data: ReadyzResponse }
  | { kind: "not_ready"; data: ReadyzResponse }
  | { kind: "unreachable" };

/** Poll GET /readyz so the header indicator reflects live dependency health. */
export function useReadyz(pollMs = 8000): ReadyzState {
  const [state, setState] = useState<ReadyzState>({ kind: "checking" });

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const data = await getReadyz();
        if (!cancelled) {
          setState({
            kind: data.status === "ready" ? "ready" : "not_ready",
            data,
          });
        }
      } catch {
        if (!cancelled) setState({ kind: "unreachable" });
      }
    };
    void check();
    const timer = window.setInterval(check, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollMs]);

  return state;
}
