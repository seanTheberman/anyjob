import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function getBookingWebhookSecret() {
  if (process.env.STRIPE_BOOKING_WEBHOOK_SECRET) return process.env.STRIPE_BOOKING_WEBHOOK_SECRET;
  const { data, error } = await (createAdminSupabaseClient() as any).rpc("get_booking_webhook_config");
  if (error) throw new Error("Booking webhook configuration unavailable");
  return typeof data?.secret === "string" && data.secret.startsWith("whsec_") ? data.secret : null;
}
