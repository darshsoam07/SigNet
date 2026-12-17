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

    const baseForRun = (previous: InternalState): InternalState =>
      previous.runId === runId
        ? previous
        : {
            runId,
            events: [],
            status: "queued",
            turn: null,
            connection: "connecting",
          };

    const onEvent = (message: MessageEvent<string>) => {
      const event = parseRunEvent(message.data);
      if (!event || seenSeq.current.has(event.seq)) return;
      seenSeq.current.add(event.seq);
      setState((previous) => {
        const current = baseForRun(previous);
        return {
          runId,
          events: [...current.events, event].sort((a, b) => a.seq - b.seq),
          status: event.status,
          turn: event.turn ?? current.turn,
          connection: TERMINAL_EVENT_TYPES.has(event.type) ? "closed" : "open",
        };
      });
      if (TERMINAL_EVENT_TYPES.has(event.type)) {
        closed = true;
        source.close();
      }
    };

    for (const type of RUN_EVENT_TYPES) {
      source.addEventListener(type, onEvent as EventListener);
    }
    source.onopen = () =>
      setState((previous) => {
        const current = baseForRun(previous);
        return current.connection === "closed"
          ? current
          : { ...current, connection: "open" };
      });
    source.onerror = () => {
      if (!closed) {
        setState((previous) => {
          const current = baseForRun(previous);
          return current.connection === "closed"
            ? current
            : { ...current, connection: "error" };
        });
      }
    };

    return () => {
      closed = true;
      source.close();
    };
  }, [runId]);

  if (state.runId !== runId) {
    return runId
      ? { events: [], status: "queued", turn: null, connection: "connecting" }
      : { events: [], status: null, turn: null, connection: "idle" };
  }
  return state;
}
