// Explicit isolated suites only. Live QA scripts are never run by this command.
const { spawnSync } = require('node:child_process');
const suites = [
  "test-job-management.cjs",
  "test-job-management-api.cjs",
  "test-service-questions.cjs",
  "test-expanded-catalogue.cjs",
  "test-admin-assistant-actions.cjs",
  "test-locationiq-autocomplete.cjs",
  "test-google-auth.cjs",
  "test-admin-select-location.cjs",
  "test-auth-email-links.cjs",
  "test-webhook-provisioning.cjs",
  "test-notification-admin-retry.cjs",
  "test-admin-record-notifications.cjs",
  "test-sitewide-email-dispatch.cjs",
  "test-notification-domain-events.cjs",
  "test-sitewide-email-handlers.cjs",
  "test-payment-notification-dedupe.cjs",
  "test-mobile-push-lifecycle.cjs",
  "test-booking-authority.cjs",
  "test-booking-fulfillment.cjs",
  "test-booking-transactions.cjs",
  "test-business-approval-policy.cjs",
  "test-business-checkout.cjs",
  "test-business-post-limit.cjs",
  "test-business-post-route.cjs",
  "test-chat-attachments.cjs",
  "test-chat-message-retries.cjs",
  "test-cron-authorization.cjs",
  "test-email-outbox.cjs",
  "test-inquiry-moderation-enum.cjs",
  "test-job-status-transitions.cjs",
  "test-login-errors.cjs",
  "test-mobile-notification-links.cjs",
  "test-notification-preferences.cjs",
  "test-notification-routes.cjs",
  "test-notification-scheduling.cjs",
  "test-payment-outbox.cjs",
  "test-private-decision-status.cjs",
  "test-private-payment-gates.cjs",
  "test-private-request-guards.cjs",
  "test-profile-authority.cjs",
  "test-provider-onboarding-safety.cjs",
  "test-public-profile-privacy.cjs",
  "test-push-delivery.cjs",
  "test-referral-flow.cjs",
  "test-review-safety.cjs",
  "test-safety-rls.cjs",
  "test-select-checkout.cjs",
  "test-seller-private-rows.cjs",
  "test-shift-action-guards.cjs",
  "test-shift-application-guards.cjs",
  "test-shift-checkout-confirmation.cjs",
  "test-shift-transactions.cjs",
  "test-support-notification-events.cjs",
  "test-support-privacy.cjs",
  "test-support-reply-route.cjs",
  "test-support-reply-transaction.cjs",
  "test-web-location-fallback.cjs"
];
let failures = 0;
for (const suite of suites) {
  const run = spawnSync(process.execPath, ['scripts/' + suite], { encoding: 'utf8', timeout: 120000 });
  if (run.status !== 0) { failures++; console.error('FAIL ' + suite + '\n' + (run.stdout || '') + (run.stderr || '') + (run.error || '')); }
  else console.log('PASS ' + suite);
}
console.log(`${suites.length - failures}/${suites.length} isolated suites passed`);
process.exitCode = failures ? 1 : 0;
