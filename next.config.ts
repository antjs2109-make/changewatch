import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Keep the demo UI fast and predictable: no remote image hosts, no telemetry deps.
};

export default nextConfig;
