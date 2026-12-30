import "server-only";
import { FEE_KEY, parseFees, type FeeContext, type BookingTokenBreakdown } from "@/lib/booking-token";
import { readSettings } from "@/lib/cms/read-settings";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function readFeeRules() {
  return parseFees((await readSettings([FEE_KEY])).get(FEE_KEY));
}

async function activeUntil(userId?: string) {
  if (!userId) return null;
  const db = createAdminSupabaseClient() as any;
  const { data, error } = await db
    .from("payment_transactions")
    .select("metadata")
    .eq("user_id", userId)
    .eq("kind", "connection_pass")
    .eq("status", "paid")
    .eq("refunded_amount", 0)
    .gt("metadata->>expires_at", new Date().toISOString())
    .order("metadata->>expires_at", { ascending: false })
    .limit(1);
  if (error) throw new Error("Membership verification unavailable");
  return (data?.[0]?.metadata?.expires_at as string | undefined) || null;
}

export async function feesFor(userId?: string): Promise<FeeContext> {
  const [rules, expiresAt] = await Promise.all([readFeeRules(), activeUntil(userId)]);
  return { rules, expiresAt };
}

// Select may be posted by an admin. Only the verified recipient gets their benefit.
// This RPC also gates checkout until the matching fulfillment migration is installed.
export async function checkoutAccount(email: string | null = null): Promise<string | undefined> {
  const { data, error } = await (createAdminSupabaseClient() as any).rpc("booking_fee_account_v1", {
    p_email: email,
  });
  if (error) throw new Error("Booking fee verification unavailable");
  return data || undefined;
}

export async function selectFees(email: string, country?: string) {
  if (country && country !== "IE") return { ...(await feesFor()), country };
  return feesFor(await checkoutAccount(email));
}

export async function paidFees(ids: string[]) {
  const result = new Map<string, number>();
  if (!ids.length) return result;
  const db = createAdminSupabaseClient() as any;
  // Bound PostgREST URL length on admin lists with hundreds of bookings.
  const batches = Array.from({ length: Math.ceil(ids.length / 80) }, (_, i) =>
    ids.slice(i * 80, (i + 1) * 80),
  );
  await Promise.all(
    batches.map(async (batch) => {
      const { data, error } = await db
        .from("payment_transactions")
        .select("source_id,amount,metadata")
        .in("kind", ["booking_token", "anyjob_select_booking_token"])
        .in("source_id", batch);
      if (error) throw new Error("Booking receipts unavailable");
      for (const row of data || []) {
        if (row.metadata?.booking_fulfilled !== false) result.set(row.source_id, Number(row.amount));
      }
    }),
  );
  return result;
}

export function originalFee(amount: number, paid?: number): BookingTokenBreakdown {
  // Pre-ledger bookings used 20% with a €20 minimum. Never reprice paid jobs.
  const bookingToken = paid ?? Math.max(20, Math.round(amount * 20) / 100);
  return {
    sellerQuote: amount,
    onsiteDue: amount,
    bookingToken,
    buyerTotal: amount + bookingToken,
    platformFee: bookingToken,
    connectionFee: 0,
    rateBps: 0,
    waived: false,
  };
}
