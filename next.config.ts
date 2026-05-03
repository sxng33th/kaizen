import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // Allow better-sqlite3 native modules in server components
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
