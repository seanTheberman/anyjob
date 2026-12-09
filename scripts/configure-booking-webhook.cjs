// Explicit one-time production provisioning. Never exports the Stripe API key.
const URL = 'https://www.anyjob.ie/api/payments/booking-webhook';
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];
async function configureBookingWebhook(stripe, admin) {
  const current = await admin.rpc('get_booking_webhook_config');
  if (current.error) throw new Error('Cannot read webhook configuration');
  if (current.data) {
    const endpoint = await stripe.webhookEndpoints.retrieve(current.data.endpointId);
    if (endpoint.url !== URL || endpoint.status !== 'enabled' || EVENTS.some(event => !endpoint.enabled_events.includes(event))) {
      throw new Error('Existing booking webhook requires operator review');
    }
    return { endpointId: endpoint.id, livemode: endpoint.livemode, existing: true };
  }
  // Never replace or disable another endpoint, or create a duplicate URL.
  for await (const endpoint of stripe.webhookEndpoints.list({ limit: 100 })) {
    if (endpoint.url === URL) throw new Error('Existing endpoint signing secret must be configured');
  }
  const endpoint = await stripe.webhookEndpoints.create({
    url: URL, enabled_events: EVENTS,
    description: 'AnyJob booking and shift fulfillment',
    metadata: { app: 'anyjob', purpose: 'booking_fulfillment' },
  }, { idempotencyKey: 'anyjob-booking-webhook-production-v1' });
  if (!endpoint.secret?.startsWith('whsec_')) throw new Error('Stripe did not return a signing secret');
  const config = { endpointId: endpoint.id, secret: endpoint.secret, url: URL, livemode: endpoint.livemode };
  const saved = await admin.rpc('save_booking_webhook_config', { p_config: config });
  if (saved.error || saved.data !== true) throw new Error('Cannot persist webhook signing secret');
  return { endpointId: endpoint.id, livemode: endpoint.livemode, existing: false };
}
module.exports = { configureBookingWebhook };
if (require.main === module && process.env.ANYJOB_PROVISION_BOOKING_WEBHOOK === '1') {
  if (process.env.VERCEL_ENV !== 'production') throw new Error('Webhook provisioning requires a production build');
  const Stripe = require('stripe');
  const { createClient } = require('@supabase/supabase-js');
  const key = process.env.stripe_secret_key || process.env.STRIPE_SECRET_KEY;
  if (!key || !/^sk_(live|test)_/.test(key)) throw new Error('Valid Stripe server key required');
  const stripe = new Stripe(key, { maxNetworkRetries: 2 });
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  configureBookingWebhook(stripe, admin).then(result => console.log('Booking webhook configured:', JSON.stringify(result)))
    .catch(() => { console.error('Booking webhook provisioning failed. Inspect endpoint/configuration; no payment was created.'); process.exitCode = 1; });
}
