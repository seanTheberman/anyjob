import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { notifyAccountEvent } from "../_shared/notifications/accounts.ts";
import { serveNotificationFunction } from "../_shared/notifications/request.ts";

serveNotificationFunction(
  "account-notifications",
  ["provider_kyc_status_changed", "business_status_changed", "job_moderation_update", "password_changed"],
  async ({ body, context }) => notifyAccountEvent(context, body),
);
