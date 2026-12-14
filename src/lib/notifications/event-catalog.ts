export type NotificationAudience = "user" | "counterparty" | "admins";
export type NotificationChannel = "email" | "in_app" | "push";

export type NotificationEventDefinition = {
  functionName: string;
  area: string;
  audience: NotificationAudience;
  channels: NotificationChannel[];
};

const channels: NotificationChannel[] = ["email", "in_app", "push"];

// This is the product-level event contract. Route-level tests use it to prevent
// new user-visible state transitions from silently losing notification coverage.
export const notificationEventCatalog = {
  job_change_requested: { functionName: "platform-notifications", area: "jobs", audience: "counterparty", channels },
  job_change_resolved: { functionName: "platform-notifications", area: "jobs", audience: "counterparty", channels },
  job_alert_subscription_updated: { functionName: "platform-notifications", area: "jobs", audience: "user", channels },
  similar_job_available: { functionName: "platform-notifications", area: "jobs", audience: "user", channels },
  admin_record_updated: { functionName: "platform-notifications", area: "administration", audience: "user", channels },
  admin_operations_updated: { functionName: "platform-notifications", area: "administration", audience: "admins", channels },
  notification_email: { functionName: "platform-notifications", area: "delivery", audience: "user", channels: ["email"] },
  email_verification_requested: { functionName: "email-verification", area: "authentication", audience: "user", channels: ["email"] },
  password_reset_requested: { functionName: "forgot-password", area: "authentication", audience: "user", channels: ["email"] },
  password_changed: { functionName: "account-notifications", area: "authentication", audience: "user", channels },
  welcome_email: { functionName: "welcome-notifications", area: "authentication", audience: "user", channels: ["email"] },
  thank_you_email: { functionName: "welcome-notifications", area: "authentication", audience: "user", channels: ["email"] },
  user_account_suspended: { functionName: "platform-notifications", area: "account", audience: "user", channels },
  user_account_restored: { functionName: "platform-notifications", area: "account", audience: "user", channels },
  user_account_message: { functionName: "platform-notifications", area: "account", audience: "user", channels },
  account_deletion_requested: { functionName: "platform-notifications", area: "account", audience: "user", channels: ["email"] },
  provider_kyc_status_changed: { functionName: "account-notifications", area: "verification", audience: "user", channels },
  provider_kyc_docs_requested: { functionName: "kyc-notifications", area: "verification", audience: "user", channels },
  buyer_kyc_pending: { functionName: "kyc-notifications", area: "verification", audience: "user", channels },
  verification_documents_submitted: { functionName: "platform-notifications", area: "verification", audience: "user", channels },
  insurance_document_submitted: { functionName: "platform-notifications", area: "verification", audience: "user", channels },
  business_status_changed: { functionName: "account-notifications", area: "business", audience: "user", channels },
  business_post_submitted: { functionName: "platform-notifications", area: "business", audience: "user", channels },
  business_post_approved: { functionName: "platform-notifications", area: "business", audience: "user", channels },
  business_post_rejected: { functionName: "platform-notifications", area: "business", audience: "user", channels },
  job_request_submitted: { functionName: "platform-notifications", area: "jobs", audience: "user", channels },
  job_marked_live: { functionName: "job-live-notifications", area: "jobs", audience: "user", channels },
  job_moderation_update: { functionName: "account-notifications", area: "jobs", audience: "user", channels },
  job_status_changed: { functionName: "job-payment-notifications", area: "jobs", audience: "user", channels },
  job_request_cancelled: { functionName: "platform-notifications", area: "jobs", audience: "counterparty", channels },
  process_live_job_reminders: { functionName: "job-reminder-notifications", area: "jobs", audience: "user", channels: ["email", "in_app"] },
  process_job_expirations: { functionName: "job-expiry-notifications", area: "jobs", audience: "user", channels: ["email", "in_app"] },
  quote_received: { functionName: "quote-notifications", area: "quotes", audience: "user", channels },
  quote_updated: { functionName: "quote-notifications", area: "quotes", audience: "user", channels },
  quote_declined: { functionName: "quote-notifications", area: "quotes", audience: "counterparty", channels },
  quote_withdrawn: { functionName: "quote-notifications", area: "quotes", audience: "counterparty", channels },
  anyjob_select_quote_received: { functionName: "select-quote-notifications", area: "quotes", audience: "user", channels },
  direct_request_received: { functionName: "quote-notifications", area: "direct_hire", audience: "counterparty", channels },
  direct_request_accepted: { functionName: "quote-notifications", area: "direct_hire", audience: "user", channels },
  direct_request_rejected: { functionName: "quote-notifications", area: "direct_hire", audience: "user", channels },
  job_payment_accepted: { functionName: "job-payment-notifications", area: "payments", audience: "counterparty", channels },
  payment_reconciled: { functionName: "platform-notifications", area: "payments", audience: "user", channels },
  payment_partially_refunded: { functionName: "platform-notifications", area: "payments", audience: "user", channels },
  payment_refunded: { functionName: "platform-notifications", area: "payments", audience: "user", channels },
  provider_plan_subscription_success: { functionName: "billing-notifications", area: "plans", audience: "user", channels },
  buyer_plan_subscription_success: { functionName: "platform-notifications", area: "plans", audience: "user", channels },
  business_plan_subscription_success: { functionName: "platform-notifications", area: "plans", audience: "user", channels },
  plan_subscription_cancelled: { functionName: "platform-notifications", area: "plans", audience: "user", channels },
  shift_application_received: { functionName: "shift-notifications", area: "shifts", audience: "user", channels },
  shift_application_accepted: { functionName: "shift-notifications", area: "shifts", audience: "counterparty", channels },
  shift_application_rejected: { functionName: "shift-notifications", area: "shifts", audience: "counterparty", channels },
  shift_application_withdrawn: { functionName: "platform-notifications", area: "shifts", audience: "user", channels },
  shift_payment_received: { functionName: "shift-notifications", area: "shifts", audience: "counterparty", channels },
  shift_completed: { functionName: "shift-notifications", area: "shifts", audience: "user", channels },
  shift_review_received: { functionName: "shift-notifications", area: "shifts", audience: "counterparty", channels },
  shift_post_cancelled: { functionName: "platform-notifications", area: "shifts", audience: "counterparty", channels },
  review_received: { functionName: "review-notifications", area: "reviews", audience: "counterparty", channels },
  review_removed: { functionName: "platform-notifications", area: "reviews", audience: "user", channels },
  admin_select_job_created: { functionName: "platform-notifications", area: "jobs", audience: "counterparty", channels },
  message_received: { functionName: "unread-alert-notifications", area: "messages", audience: "counterparty", channels },
  process_unread_alerts: { functionName: "unread-alert-notifications", area: "messages", audience: "counterparty", channels: ["email", "in_app"] },
  support_ticket_created: { functionName: "support-notifications", area: "support", audience: "user", channels },
  support_ticket_created_admin: { functionName: "support-notifications", area: "support", audience: "admins", channels },
  support_user_replied: { functionName: "support-notifications", area: "support", audience: "admins", channels },
  support_admin_replied: { functionName: "support-notifications", area: "support", audience: "user", channels },
  support_status_changed: { functionName: "support-notifications", area: "support", audience: "user", channels },
  support_ticket_reopened: { functionName: "support-notifications", area: "support", audience: "admins", channels },
  safety_report_received: { functionName: "platform-notifications", area: "safety", audience: "user", channels },
  safety_report_submitted_admin: { functionName: "platform-notifications", area: "safety", audience: "admins", channels },
  safety_report_status_changed: { functionName: "platform-notifications", area: "safety", audience: "user", channels },
  provider_terms_accepted: { functionName: "legal-notifications", area: "legal", audience: "user", channels: ["email", "in_app"] },
  process_weekly_activity: { functionName: "activity-notifications", area: "activity", audience: "user", channels: ["email"] },
  process_pending_email_outbox: { functionName: "activity-notifications", area: "operations", audience: "admins", channels: [] },
  promo_campaign: { functionName: "promo-notifications", area: "marketing", audience: "user", channels: ["email"] },
  admin_broadcast_email: { functionName: "promo-notifications", area: "marketing", audience: "user", channels: ["email"] },
} as const satisfies Record<string, NotificationEventDefinition>;

export type NotificationEvent = keyof typeof notificationEventCatalog;

export const notificationFunctionByAction = Object.fromEntries(
  Object.entries(notificationEventCatalog).map(([event, definition]) => [event, definition.functionName]),
) as Record<string, string>;
