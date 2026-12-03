import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import {
  processPendingEmailOutbox,
  processWeeklyActivityEmails,
} from "../_shared/notifications/activity.ts";
import { serveNotificationFunction } from "../_shared/notifications/request.ts";

serveNotificationFunction(
  "activity-notifications",
  ["process_weekly_activity", "process_pending_email_outbox"],
  async ({ action, body, context }) => {
    if (action === "process_pending_email_outbox") return processPendingEmailOutbox(context, body);
    return processWeeklyActivityEmails(context, body);
  },
);
