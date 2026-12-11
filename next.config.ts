import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright-core"],
  outputFileTracingIncludes: {
    "/*": ["./data/**/*"],
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
