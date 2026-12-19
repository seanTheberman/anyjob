import { readSettings } from "@/lib/cms/read-settings";
import { footerContent, footerKeys } from "@/lib/cms/footer";

export async function GET() {
  try {
    const settings = await readSettings(footerKeys);
    return Response.json(footerContent(settings), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not load footer links." }, { status: 503 });
  }
}
