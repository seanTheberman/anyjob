import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { notifyPlatformEvent, platformEventSpecs } from "../_shared/notifications/platform.ts";
import { serveNotificationFunction } from "../_shared/notifications/request.ts";

serveNotificationFunction(
  "platform-notifications",
  Object.keys(platformEventSpecs),
  async ({ body, context }) => notifyPlatformEvent(context, body),
);
