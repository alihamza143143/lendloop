import { clerkSetup } from "@clerk/testing/playwright";

// Gets a Clerk testing token so automated sign-ins aren't blocked as bots.
export default async function globalSetup() {
  await clerkSetup({
    publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    secretKey: process.env.CLERK_SECRET_KEY,
  });
}
