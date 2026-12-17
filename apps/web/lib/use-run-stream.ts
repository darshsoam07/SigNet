"use client";

import type { AgentTurn, RunStatus } from "@signet/contracts";
import { useEffect, useRef, useState } from "react";

import {
  parseRunEvent,
  runEventsUrl,
  RUN_EVENT_TYPES,
  TERMINAL_EVENT_TYPES,
  type RunEvent,
} from "@/lib/api";

export type StreamConnection = "idle" | "connecting" | "open" | "closed" | "error";

export interface RunStreamState {
  events: RunEvent[];
  status: RunStatus | null;
  turn: AgentTurn | null;
  connection: StreamConnection;
}

/**
 * Subscribe to a run's SSE stream (GET /api/v1/runs/{id}/events).
 * The server replays persisted events first, then live Redis events;
 * duplicates are dropped by sequence number. The stream closes itself
 * on the terminal event.
 */
interface InternalState extends RunStreamState {
  runId: string | null;
}

export function useRunStream(runId: string | null): RunStreamState {
  const [state, setState] = useState<InternalState>({
    runId: null,
    events: [],
    status: null,
    turn: null,
    connection: "idle",
  });
  const seenSeq = useRef<Set<number>>(new Set());

  useEffect(() => {
    seenSeq.current = new Set();
    if (!runId) return;

    const source = new EventSource(runEventsUrl(runId));
    let closed = false;

    const onEvent = (message: MessageEvent<string>) => {
      const event = parseRunEvent(message.data);
      if (!event || seenSeq.current.has(event.seq)) return;
      seenSeq.current.add(event.seq);
      setState((previous) => ({
        runId,
        events: [
          ...(previous.runId === runId ? previous.events : []),
          event,
        ].sort((a, b) => a.seq - b.seq),
        status: event.status,
        turn: event.turn ?? (previous.runId === runId ? previous.turn : null),
        connection: TERMINAL_EVENT_TYPES.has(event.type) ? "closed" : "open",
      }));
      if (TERMINAL_EVENT_TYPES.has(event.type)) {
        closed = true;
        source.close();
      }
    };

    for (const type of RUN_EVENT_TYPES) {
      source.addEventListener(type, onEvent as EventListener);
    }
    source.onopen = () =>
      setState((previous) =>
        previous.connection === "closed"
          ? previous
          : { ...previous, connection: "open" },
      );
    source.onerror = () => {
      if (!closed) {
        setState((previous) =>
          previous.connection === "closed"
            ? previous
            : { ...previous, connection: "error" },
        );
      }
    };

    return () => {
      closed = true;
      source.close();
    };
  }, [runId]);

  // A new runId derives a fresh state without an effect round-trip.
  if (state.runId !== runId) {
    return runId
      ? { events: [], status: "queued", turn: null, connection: "connecting" }
      : { events: [], status: null, turn: null, connection: "idle" };
  }
  return state;
}
