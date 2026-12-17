import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@libsql/client", "libsql", "undici", "nodemailer", "drizzle-orm", "zod"],
  experimental: {
    serverActions: {
      bodySizeLimit: "16mb",
    },
  },
  images: {
    qualities: [75, 90],
  },
  devIndicators: false,
  poweredByHeader: false,
};

export default nextConfig;
