import { auth } from "@clerk/nextjs/server";
import { AppShell } from "@/components/AppShell";

// Every page in this group needs a signed-in user. Signed-out visitors are
// redirected to sign in before anything renders. This is a convenience: the
// real protection is in Convex, where every function checks the user again.
export default async function SignedInLayout({ children }: LayoutProps<"/">) {
  await auth.protect();
  return <AppShell>{children}</AppShell>;
}
