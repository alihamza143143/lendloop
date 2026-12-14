import type { AuthConfig } from "convex/server";

// Convex verifies Clerk's session JWT on every request (signature via Clerk's
// JWKS, issuer and audience). CLERK_JWT_ISSUER_DOMAIN is the Clerk Frontend
// API URL, set as a Convex environment variable, not in code.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
