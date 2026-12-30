import { NextRequest, NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe/server";
import { fulfillPass } from "@/lib/payments/connection-pass";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  let mobile = params.get("cancel") === "mobile";
  let status = "cancelled";
  const id = params.get("session_id");
  if (id) {
    try {
      const session = await getStripe().checkout.sessions.retrieve(id);
      mobile = session.metadata?.client === "mobile";
      await fulfillPass(session);
      status = "success";
    } catch {
      status = "pending";
    }
  }
  const target = mobile ? "anyjob://plans" : request.nextUrl.origin + "/pricing";
  return new NextResponse(null, { status: 302, headers: { Location: target + "?pass=" + status } });
}
