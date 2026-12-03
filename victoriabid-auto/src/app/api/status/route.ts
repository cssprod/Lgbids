import { liveStatus } from "@/lib/live";

export const dynamic = "force-dynamic";

/** Polled by the open pages so they update on their own (see src/components/live.tsx). */
export async function GET(request: Request) {
  const tender = new URL(request.url).searchParams.get("tender");
  return Response.json(await liveStatus(tender), { headers: { "Cache-Control": "no-store" } });
}
