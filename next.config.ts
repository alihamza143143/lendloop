import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dev-only route indicator sits on top of the phone tab bar.
  devIndicators: false,
  // Pages read live data from Convex on the client, so there is nothing for
  // Cache Components to cache here; leaving it off keeps the setup simple.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
