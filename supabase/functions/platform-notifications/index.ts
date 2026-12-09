import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { notifyPlatformEvent, platformEventSpecs } from "../_shared/notifications/platform.ts";
import { serveNotificationFunction } from "../_shared/notifications/request.ts";
import { notifyNotificationEmail } from "../_shared/notifications/notification-email.ts";

serveNotificationFunction(
  "platform-notifications",
  [...Object.keys(platformEventSpecs), "notification_email"],
  async ({ action, body, context }) => action === "notification_email"
    ? notifyNotificationEmail(context, body) : notifyPlatformEvent(context, body),
);
