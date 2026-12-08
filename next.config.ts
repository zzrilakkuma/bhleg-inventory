import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the workspace root: a stray lockfile in a parent directory otherwise
  // makes Turbopack pick the wrong root and breaks next/font resolution in dev.
  turbopack: { root: __dirname },
};

export default nextConfig;
