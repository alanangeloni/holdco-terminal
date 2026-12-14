import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  // The ops database is loaded lazily on the server. Keeping the drivers external
  // stops the bundler from pulling the embedded Postgres wasm build into a client graph.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
};

export default nextConfig;
