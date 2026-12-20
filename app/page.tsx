import { ConvexApp } from "@/components/ConvexApp";
import { LocalApp } from "@/components/LocalApp";

// Read NEXT_PUBLIC_CONVEX_URL at request time so the same build can run as the
// zero-config demo (no env) or against a live Convex deployment (env set).
export const dynamic = "force-dynamic";

export default function HomePage() {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (convexUrl) {
    return <ConvexApp convexUrl={convexUrl} />;
  }
  return <LocalApp />;
}
