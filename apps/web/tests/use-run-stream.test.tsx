import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useRunStream } from "../lib/use-run-stream";

class MockEventSource {
  static instances: MockEventSource[] = [];

  readonly url: string;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  private listeners = new Map<string, Set<EventListener>>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: EventListener): void {
    const existing = this.listeners.get(type) ?? new Set<EventListener>();
    existing.add(listener);
    this.listeners.set(type, existing);
  }

  close(): void {
    this.closed = true;
  }

  emitOpen(): void {
    this.onopen?.(new Event("open"));
  }

  emitError(): void {
    this.onerror?.(new Event("error"));
  }

  emitEvent(type: string, payload: Record<string, unknown>): void {
    const message = new MessageEvent(type, { data: JSON.stringify(payload) });
    for (const listener of this.listeners.get(type) ?? []) {
      listener(message);
    }
  }
}

function makeWireEvent(
  runId: string,
  seq: number,
  type: string,
  status: string,
): Record<string, unknown> {
  return {
    runId,
    seq,
    type,
    domain: "container_orchestration",
    status,
    message: `msg-${seq}`,
    turn: null,
    dryRun: null,
    createdAt: "2026-12-17T00:00:00Z",
  };
}

describe("useRunStream regression suite", () => {
  beforeEach(() => {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("surfaces connection='error' when onerror fires before any event arrives", () => {
    const { result } = renderHook(() => useRunStream("run_err_1"));

    expect(result.current.connection).toBe("connecting");
    const source = MockEventSource.instances[0];
    expect(source.url).toContain("/api/v1/runs/run_err_1/events");

    act(() => {
      source.emitError();
    });

    expect(result.current.connection).toBe("error");
    expect(result.current.events).toHaveLength(0);
  });

  it("resets stale closed state when switching to a new runId", () => {
    const { result, rerender } = renderHook(
      ({ runId }: { runId: string | null }) => useRunStream(runId),
      { initialProps: { runId: "run_first" } },
    );

    const first = MockEventSource.instances[0];
    act(() => {
      first.emitOpen();
      first.emitEvent("run.done", makeWireEvent("run_first", 1, "run.done", "done"));
    });

    expect(result.current.connection).toBe("closed");
    expect(first.closed).toBe(true);

    rerender({ runId: "run_second" });
    expect(result.current.connection).toBe("connecting");
    expect(result.current.events).toHaveLength(0);

    const second = MockEventSource.instances[1];
    act(() => {
      second.emitOpen();
    });
    expect(result.current.connection).toBe("open");

    act(() => {
      second.emitError();
    });
    expect(result.current.connection).toBe("error");
  });
});
