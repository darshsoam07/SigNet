import {
  AGENT_DOMAINS,
  isAgentDomain,
  type AgentDomain,
} from "@signet/contracts";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HomeExperience } from "@/components/home/HomeExperience";
import { DOMAIN_META } from "@/lib/domains";

/** All 8 specialist routes, statically generated from the contract. */
export function generateStaticParams(): Array<{ domain: AgentDomain }> {
  return AGENT_DOMAINS.map((domain) => ({ domain }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ domain: string }>;
}): Promise<Metadata> {
  const { domain } = await params;
  if (!isAgentDomain(domain)) {
    return { title: "Agent not found · Signet" };
  }
  const meta = DOMAIN_META[domain];
  return {
    title: `${meta.role} · Signet`,
    description: meta.tagline,
  };
}

export default async function AgentPage({
  params,
}: {
  params: Promise<{ domain: string }>;
}) {
  const { domain } = await params;
  if (!isAgentDomain(domain)) {
    notFound();
  }
  return <HomeExperience initialDomain={domain} />;
}
