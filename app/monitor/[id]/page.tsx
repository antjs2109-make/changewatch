import { ConvexApp } from "@/components/ConvexApp";
import { LocalApp } from "@/components/LocalApp";

export const dynamic = "force-dynamic";

/**
 * Diff Inspector deep link: /monitor/{id}
 * Renders the same dashboard with that monitor pre-selected.
 */
export default async function MonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let decoded = id;
  try {
    decoded = decodeURIComponent(id);
  } catch {
    // keep raw id
  }

  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (convexUrl) {
    return <ConvexApp convexUrl={convexUrl} initialMonitorId={decoded} />;
  }
  return <LocalApp initialMonitorId={decoded} />;
}
