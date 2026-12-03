import { createAdminSupabaseClient } from "@/lib/supabase/admin";

import { updatePublicEmailPreferences } from "./actions";

export const dynamic = "force-dynamic";

export default async function EmailPreferencesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const saved = params.saved === "1";
  const admin = createAdminSupabaseClient() as never as { from(table: string): any };
  const { data } = token
    ? await admin
      .from("user_notification_preferences")
      .select("message_emails,activity_digest_emails,marketing_emails")
      .eq("unsubscribe_token", token)
      .maybeSingle()
    : { data: null };

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-5 py-12">
      <div className="border-b-4 border-red-600 pb-5">
        <p className="text-sm font-bold uppercase tracking-widest text-red-600">AnyJob</p>
        <h1 className="mt-2 text-3xl font-bold text-gray-950">Email preferences</h1>
      </div>
      {!data ? (
        <div className="mt-8 rounded-lg border border-gray-200 bg-white p-5 text-gray-700">
          This preference link is invalid or expired. Sign in to AnyJob and open Account &gt; Notifications instead.
        </div>
      ) : (
        <form action={updatePublicEmailPreferences} className="mt-8 space-y-4">
          <input type="hidden" name="token" value={token} />
          {saved ? <p className="rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">Your email preferences were saved.</p> : null}
          {params.error === "save" ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">Your preferences could not be saved. Please retry.</p> : null}
          <p className="text-sm leading-6 text-gray-600">
            Essential security, verification, payment, legal, and active-job emails cannot be disabled here.
          </p>
          {[
            ["message_emails", "New message emails", data.message_emails],
            ["activity_digest_emails", "Weekly listing and account activity", data.activity_digest_emails],
            ["marketing_emails", "Tips, plan news, and promotional offers", data.marketing_emails],
          ].map(([name, label, checked]) => (
            <label key={String(name)} className="flex items-center justify-between gap-4 rounded-lg border border-gray-200 bg-white p-4">
              <span className="font-medium text-gray-900">{String(label)}</span>
              <input name={String(name)} type="checkbox" defaultChecked={Boolean(checked)} className="h-5 w-5 rounded border-gray-300 text-red-600" />
            </label>
          ))}
          <button type="submit" className="h-11 rounded-lg bg-red-600 px-5 font-semibold text-white hover:bg-red-700">Save preferences</button>
        </form>
      )}
    </main>
  );
}
