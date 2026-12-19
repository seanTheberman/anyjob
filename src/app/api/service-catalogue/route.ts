import { readServiceCatalogue } from "@/lib/service-catalogue/server";
export async function GET() {
  try {
    return Response.json(await readServiceCatalogue(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Service categories could not be loaded. Please retry." }, { status: 503 });
  }
}
