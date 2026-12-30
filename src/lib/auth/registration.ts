import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type Fields = Record<string, unknown>;

export async function completeRegistration(location: Fields, account: Fields, profile: Fields | null, shift: Fields | null, marketing: boolean) {
  const db = createAdminSupabaseClient() as any;
  const result = await db.rpc("complete_market_registration", {
    p_location: location, p_account: account, p_provider: profile, p_shift: shift, p_marketing: marketing,
  });
  if (!result.error && result.data === true) return;
  throw new Error("Registration could not be confirmed");
}

export const incompleteRegistration = {
  incomplete: true,
  error: "Account setup could not be confirmed. Sign in with the same email and return to registration to finish missing setup. If your profile already exists, open your dashboard.",
};
export const verificationWarning = "Account created. We could not confirm the verification email. Check your inbox before requesting another link.";
