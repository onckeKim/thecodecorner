import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The SQL grading sandbox loads sql.js (SQLite/WebAssembly) at runtime inside a worker
  // thread, so keep it as a real package in node_modules rather than bundling it, and make
  // sure its files ship with the serverless functions.
  serverExternalPackages: ["sql.js"],
  outputFileTracingIncludes: {
    "/**": ["./node_modules/sql.js/dist/sql-wasm-inline.js", "./node_modules/sql.js/package.json"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
