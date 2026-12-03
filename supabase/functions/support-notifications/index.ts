import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { notifySupportTicket } from "../_shared/notifications/support.ts";
import { serveNotificationFunction } from "../_shared/notifications/request.ts";

serveNotificationFunction(
  "support-notifications",
  [
    "support_ticket_created",
    "support_ticket_created_admin",
    "support_user_replied",
    "support_admin_replied",
    "support_status_changed",
    "support_ticket_reopened",
  ],
  async ({ body, context }) => notifySupportTicket(context, body)
);
