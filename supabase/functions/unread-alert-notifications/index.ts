import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { cleanText } from "../_shared/tokens.ts";
import { notifyMessageReceived, processUnreadAlerts } from "../_shared/notifications/unread-alerts.ts";
import { serveNotificationFunction } from "../_shared/notifications/request.ts";

serveNotificationFunction(
  "unread-alert-notifications",
  ["process_unread_alerts", "message_received"],
  async ({ action, body, context }) => {
    if (action === "message_received") return notifyMessageReceived(context, body);
    return processUnreadAlerts(context, {
      userId: cleanText(body.userId),
      limit: Number(body.limit || 250),
    });
  },
);
