// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GET,
  POST,
} from "../src/app/api/orchestrator/[...path]/route";

describe("orchestrator proxy route (/api/orchestrator/[...path])", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("returns 404 for disallowed or traversal paths without calling upstream", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    for (const segments of [[], ["admin"], ["..", "readyz"], ["api", "v2", "runs"]]) {
      const req = new NextRequest("http://localhost:3000/api/orchestrator/test");
      const res = await GET(req, { params: Promise.resolve({ path: segments }) });
      expect(res.status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards allowed GET requests to runtime ORCHESTRATOR_URL with whitelisted headers only", async () => {
    vi.stubEnv("ORCHESTRATOR_URL", "http://orchestrator:8000/");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: "ready" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const req = new NextRequest(
      "http://localhost:3000/api/orchestrator/api/v1/runs?limit=10",
      {
        method: "GET",
        headers: {
          authorization: "Bearer test-jwt",
          cookie: "session=should-not-forward",
        },
      },
    );

    const res = await GET(req, {
      params: Promise.resolve({ path: ["api", "v1", "runs"] }),
    });

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://orchestrator:8000/api/v1/runs?limit=10");
    const forwarded = new Headers(init?.headers);
    expect(forwarded.get("authorization")).toBe("Bearer test-jwt");
    expect(forwarded.get("cookie")).toBeNull();
  });

  it("preserves SSE streaming headers for text/event-stream responses", async () => {
    vi.stubEnv("ORCHESTRATOR_URL", "http://orchestrator:8000");
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": heartbeat\n\n"));
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream; charset=utf-8" },
        }),
      ),
    );

    const req = new NextRequest(
      "http://localhost:3000/api/orchestrator/api/v1/runs/r1/events",
      { headers: { "last-event-id": "2" } },
    );

    const res = await GET(req, {
      params: Promise.resolve({ path: ["api", "v1", "runs", "r1", "events"] }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("cache-control")).toBe("no-cache, no-transform");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    expect(await res.text()).toBe(": heartbeat\n\n");
  });

  it("returns 502 JSON when the upstream orchestrator is unreachable", async () => {
    vi.stubEnv("ORCHESTRATOR_URL", "http://orchestrator:8000");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed")),
    );

    const req = new NextRequest(
      "http://localhost:3000/api/orchestrator/api/v1/runs",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "scale replicas" }),
      },
    );

    const res = await POST(req, {
      params: Promise.resolve({ path: ["api", "v1", "runs"] }),
    });

    expect(res.status).toBe(502);
    const body = (await res.json()) as { detail: string };
    expect(body.detail).toContain("http://orchestrator:8000");
  });
});
