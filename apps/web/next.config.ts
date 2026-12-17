import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image in this directory.
  output: "standalone",
  // The contracts workspace package ships TypeScript source.
  transpilePackages: ["@signet/contracts"],
};

export default nextConfig;
