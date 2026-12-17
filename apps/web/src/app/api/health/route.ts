import { AGENT_DOMAINS } from "@signet/contracts";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({
    status: "ok",
    service: "web",
    domains: AGENT_DOMAINS,
  });
}
