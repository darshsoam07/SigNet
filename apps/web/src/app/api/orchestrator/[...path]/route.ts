import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_EXACT = new Set(["health", "healthz", "ready", "readyz"]);
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "authorization",
  "content-type",
  "last-event-id",
  "x-actor",
  "x-role",
  "x-signature",
];

function getOrchestratorBaseUrl(): string {
  return (process.env.ORCHESTRATOR_URL ?? "http://127.0.0.1:8000")
    .trim()
    .replace(/\/$/, "");
}

function isAllowedPath(segments: string[]): boolean {
  if (segments.length === 0) return false;
  if (segments.some((s) => s === "" || s === "." || s === "..")) return false;
  const joined = segments.join("/");
  return ALLOWED_EXACT.has(joined) || joined.startsWith("api/v1/");
}

async function proxy(
  request: NextRequest,
  params: { path: string[] },
): Promise<Response> {
  if (!isAllowedPath(params.path)) {
    return Response.json({ detail: "not found" }, { status: 404 });
  }

  const target = `${getOrchestratorBaseUrl()}/${params.path.join("/")}${request.nextUrl.search}`;
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  let body: ArrayBuffer | undefined;
  if (request.method === "POST") {
    const raw = await request.arrayBuffer();
    if (raw.byteLength > 0) body = raw;
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: request.signal,
    });
  } catch {
    return Response.json(
      { detail: `Orchestrator unreachable at ${getOrchestratorBaseUrl()}` },
      { status: 502 },
    );
  }

  const responseHeaders = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) responseHeaders.set("content-type", contentType);

  if (contentType?.includes("text/event-stream")) {
    responseHeaders.set("cache-control", "no-cache, no-transform");
    responseHeaders.set("connection", "keep-alive");
    responseHeaders.set("x-accel-buffering", "no");
  } else {
    responseHeaders.set("cache-control", "no-store");
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  return proxy(request, await context.params);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  return proxy(request, await context.params);
}
