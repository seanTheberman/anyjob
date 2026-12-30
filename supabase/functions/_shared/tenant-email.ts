import nodemailer from "nodemailer";

import { createAdminClient } from "./supabase-admin.ts";

type TenantRow = {
  id: string;
  slug: string;
  name: string;
  app_url: string | null;
};

type EmailConfigRow = {
  id: string;
  tenant_id: string;
  from_email: string;
  from_name: string;
  reply_to_email: string | null;
  smtp_host: string;
  smtp_port: number;
  smtp_secure: boolean;
  smtp_username: string;
  smtp_password: string | null;
};

export type TenantContext = {
  tenant: TenantRow;
  emailConfig: EmailConfigRow;
};

export type OutboxInput = {
  eventKey: string;
  dedupeKey?: string | null;
  recipientUserId?: string | null;
  recipientEmail: string;
  subject: string;
  html: string;
  text?: string | null;
  sourceTable?: string | null;
  sourceId?: string | null;
  metadata?: Record<string, unknown>;
};

export type EmailCategory = "transactional" | "messages" | "activity" | "marketing";

export async function getTenantContext(tenantSlug = "default"): Promise<TenantContext> {
  const supabase = createAdminClient();

  const { data: tenant, error: tenantError } = await supabase
    .from("tenants")
    .select("id, slug, name, app_url")
    .eq("slug", tenantSlug)
    .eq("is_active", true)
    .maybeSingle();

  if (tenantError) throw tenantError;
  if (!tenant) throw new Error(`Tenant '${tenantSlug}' is not configured`);

  const { data: emailConfig, error: configError } = await supabase
    .from("tenant_email_configs")
    .select("id, tenant_id, from_email, from_name, reply_to_email, smtp_host, smtp_port, smtp_secure, smtp_username, smtp_password")
    .eq("tenant_id", tenant.id)
    .eq("is_active", true)
    .maybeSingle();

  if (configError) throw configError;
  if (!emailConfig) throw new Error(`No active email config for tenant '${tenantSlug}'`);
  if (!emailConfig.smtp_password) throw new Error(`SMTP password is missing for tenant '${tenantSlug}'`);

  return { tenant, emailConfig };
}

function textFromHtml(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function sendTenantEmail(context: TenantContext, input: OutboxInput, outboxId?: string) {
  const config = context.emailConfig;
  const transporter = nodemailer.createTransport({
    host: config.smtp_host,
    port: config.smtp_port,
    secure: config.smtp_secure,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: {
      user: config.smtp_username,
      pass: config.smtp_password || "",
    },
  });

  return transporter.sendMail({
    ...(outboxId ? { messageId: `<outbox-${outboxId}@${config.from_email.split("@").pop()}>` } : {}),
    from: `"${config.from_name}" <${config.from_email}>`,
    to: input.recipientEmail,
    replyTo: config.reply_to_email || config.from_email,
    subject: input.subject,
    html: input.html,
    text: input.text || textFromHtml(input.html),
  });
}

export async function queueAndSendEmail(context: TenantContext, input: OutboxInput, options: { background?: boolean } = {}) {
  const supabase = createAdminClient();
  const outboxPayload = {
    tenant_id: context.tenant.id,
    event_key: input.eventKey,
    dedupe_key: input.dedupeKey || null,
    recipient_user_id: input.recipientUserId || null,
    recipient_email: input.recipientEmail,
    subject: input.subject,
    html_body: input.html,
    text_body: input.text || null,
    source_table: input.sourceTable || null,
    source_id: input.sourceId || null,
    metadata: input.metadata || {},
    status: "pending",
  };

  const { data: row, error: insertError } = await supabase
    .from("email_outbox")
    .insert(outboxPayload)
    .select("id,status")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      return { skipped: true, reason: "duplicate" };
    }
    throw insertError;
  }

  const runtime = (globalThis as unknown as { EdgeRuntime?: { waitUntil(task: Promise<unknown>): void } }).EdgeRuntime;
  if (options.background && runtime?.waitUntil) {
    // The durable row exists before acknowledging. SMTP can finish after the HTTP response.
    runtime.waitUntil(deliverQueuedEmail(context, row.id, input, "pending", 0).catch((error) => {
      console.error("Background email delivery failed:", row.id, error);
    }));
    return { queued: true, id: row.id };
  }
  return deliverQueuedEmail(context, row.id, input, "pending", 0);
}

async function deliverQueuedEmail(context: TenantContext, id: string, input: OutboxInput, previousStatus: string, previousAttempts: number) {
  const supabase = createAdminClient();
  const attempts = previousAttempts + 1;
  // A compare-and-set claim prevents the request handler and retry worker sending together.
  const { data: claimed, error: claimError } = await supabase.from("email_outbox")
    // SMTP cannot participate in a database transaction. A crash after handing
    // mail to SMTP is ambiguous. Hold it for review instead of auto-resending.
    .update({ status: "sending", attempts, send_after: "infinity", updated_at:new Date().toISOString() })
    .eq("id", id).eq("tenant_id", context.tenant.id)
    .eq("status", previousStatus).eq("attempts", previousAttempts)
    .select("id").maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return { skipped: true, reason: "already_claimed", id };
  try {
    await sendTenantEmail(context, input, id);
  } catch (error) {
    const smtp = error as {code?:string;responseCode?:number;command?:string};
    // A negative SMTP reply or a failure before message transmission is safe
    // to retry. A socket loss during DATA may have happened after acceptance.
    const definite = Number(smtp?.responseCode) >= 400 ||
      ["ECONNECTION","EDNS","EAUTH","EENVELOPE","ECONNREFUSED"].includes(smtp?.code || "") ||
      ["CONN","AUTH","EHLO","HELO","MAIL FROM","RCPT TO"].includes(smtp?.command || "");
    const retryMinutes = Math.min(60 * 24, 5 * (2 ** Math.max(attempts - 1, 0)));
    const {error: saveError} = await supabase.from("email_outbox").update({
      status: "failed",
      last_error: definite ? "SMTP rejected or unavailable" : "SMTP outcome unknown. Review before retry.",
      send_after: definite ? new Date(Date.now() + retryMinutes * 60_000).toISOString() : "infinity",
    }).eq("id", id).eq("status", "sending").eq("attempts", attempts);
    if (saveError) throw new Error("Could not record mail failure");
    throw new Error(definite ? "Email send failed" : "SMTP outcome unknown");
  }

  // Retry the acknowledgement alone. Never return an accepted message to the
  // send queue, even if both writes fail or a previous commit lost its reply.
  const sentAt = new Date().toISOString();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await supabase.from("email_outbox")
        .update({ status: "sent", sent_at: sentAt, last_error: null })
        .eq("id", id).eq("status", "sending").eq("attempts", attempts)
        .select("id").maybeSingle();
      if (!error && data?.id) return { sent: true, id };
    } catch { /* only repeat the conditional acknowledgement */ }
  }
  throw new Error("SMTP accepted. Could not confirm outbox status.");
}

export async function emailPreferenceForUser(userId: string | null | undefined, category: EmailCategory) {
  if (!userId || category === "transactional") {
    return { allowed: true, token: null as string | null };
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("user_notification_preferences")
    .select("message_emails,activity_digest_emails,marketing_emails,unsubscribe_token")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    const { data: created, error: createError } = await supabase
      .from("user_notification_preferences")
      .upsert({ user_id: userId }, { onConflict: "user_id" })
      .select("message_emails,activity_digest_emails,marketing_emails,unsubscribe_token")
      .single();
    if (createError) throw createError;
    return {
      allowed: category === "messages" ? created.message_emails !== false
        : category === "activity" ? created.activity_digest_emails !== false
        : created.marketing_emails === true,
      token: created.unsubscribe_token || null,
    };
  }

  return {
    allowed: category === "messages" ? data.message_emails !== false
      : category === "activity" ? data.activity_digest_emails !== false
      : data.marketing_emails === true,
    token: data.unsubscribe_token || null,
  };
}

export async function retryPendingEmailOutbox(context: TenantContext, limit = 50) {
  const supabase = createAdminClient();
  const safeLimit = Math.min(Math.max(Number(limit || 50), 1), 200);
  const retryCutoff = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data: rows, error } = await supabase
    .from("email_outbox")
    .select("id,event_key,dedupe_key,recipient_user_id,recipient_email,subject,html_body,text_body,source_table,source_id,metadata,attempts,status")
    .eq("tenant_id", context.tenant.id)
    .in("status", ["pending", "failed", "sending"])
    .lte("send_after", new Date().toISOString())
    .gte("created_at", retryCutoff)
    .lt("attempts", 5)
    .order("created_at", { ascending: true })
    .limit(safeLimit);

  if (error) throw error;
  const results = [];
  const startedAt = Date.now();

  for (const row of rows || []) {
    if (Date.now() - startedAt > 15_000) break;
    try {
      const result = await deliverQueuedEmail(context, row.id, {
        eventKey: row.event_key,
        dedupeKey: row.dedupe_key,
        recipientUserId: row.recipient_user_id,
        recipientEmail: row.recipient_email,
        subject: row.subject,
        html: row.html_body,
        text: row.text_body,
        sourceTable: row.source_table,
        sourceId: row.source_id,
        metadata: row.metadata || {},
      }, row.status, Number(row.attempts || 0));
      results.push({ id: row.id, sent: "sent" in result && result.sent === true, skipped: "skipped" in result });
    } catch (sendError) {
      console.error("Outbox retry failed:", row.id, sendError);
      results.push({ id: row.id, sent: false });
    }
  }

  return {
    morePossible: results.length < (rows || []).length || results.length === safeLimit,
    processed: results.length,
    sent: results.filter((result) => result.sent).length,
    failed: results.filter((result) => !result.sent && !result.skipped).length,
    skipped: results.filter((result) => result.skipped).length,
  };
}

export function brandedEmail(
  title: string,
  body: string,
  action?: { label: string; url: string },
  options: { preferencesUrl?: string | null; category?: EmailCategory } = {},
) {
  const actionUrl = action ? escapeHtml(action.url) : "";
  const actionLabel = action ? escapeHtml(action.label) : "";
  const actionHtml = action
    ? `<p style="margin:28px 0 10px"><a href="${actionUrl}" style="display:inline-block;background:#e11d2e;color:#fff;text-decoration:none;border-radius:12px;padding:13px 20px;font-weight:700">${actionLabel}</a></p><p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280">If the button does not open, use this secure link:<br><a href="${actionUrl}" style="color:#2563eb;word-break:break-all">${actionUrl}</a></p>`
    : "";

  const preferencesUrl = options.preferencesUrl ? escapeHtml(options.preferencesUrl) : "";
  const preferencesHtml = preferencesUrl
    ? `<p style="margin:10px 0 0;font-size:12px;line-height:1.5;color:#8b95a7"><a href="${preferencesUrl}" style="color:#6b7280">Manage email preferences</a>${options.category === "marketing" ? " or unsubscribe from marketing" : ""}.</p>`
    : "";

  return `<!doctype html>
<html>
  <body style="margin:0;background:#f5f7fb;font-family:Inter,Arial,sans-serif;color:#172033">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f7fb;padding:32px 12px">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#fff;border:1px solid #e4e8f0;border-radius:18px;overflow:hidden">
            <tr>
              <td style="padding:24px 30px 12px">
                <img src="https://www.anyjob.ie/anyjoblogo-wordmark.png" width="156" alt="AnyJob" style="display:block;max-width:156px;height:auto;border:0" />
              </td>
            </tr>
            <tr>
              <td style="padding:12px 30px 32px">
                <h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:#111827">${title}</h1>
                <div style="font-size:16px;line-height:1.65;color:#4b5563">${body}</div>
                ${actionHtml}
                <p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#8b95a7">This message was sent by AnyJob because of activity on your account, listings, jobs, or communication preferences.</p>
                ${preferencesHtml}
              </td>
            </tr>
            <tr>
              <td style="border-top:1px solid #eef0f4;padding:16px 30px;text-align:center;font-size:11px;letter-spacing:1.8px;color:#c1c7d0">ANYJOB VERIFIED MARKETPLACE EMAIL</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
