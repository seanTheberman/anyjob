// A Git push must not replace production with code whose database migration is missing.
async function verifyCatalogueSchema({ url, key, fetchImpl = fetch }) {
  if (!url || !key) throw new Error('Supabase configuration is required to verify the service catalogue migration.');
  const checks = [
    ['service_categories?select=id,slug,name,aliases,is_active,supports_online&limit=0', '20261216093000_admin_service_catalogue.sql'],
    ['service_subcategories?select=id,category_slug,slug,icon,is_active,supports_online&limit=0', '20261219233000_service_icons.sql'],
    ['service_inquiries?select=subcategory_slugs&limit=0', '20261219090000_beauty_multiple_services.sql'],
  ];
  await Promise.all(checks.map(async ([path, migration]) => {
    const response = await fetchImpl(`${url}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Database readiness check failed (HTTP ${response.status}). Apply ${migration} before deploying this version.`);
  }));
  const ready = await fetchImpl(`${url}/rest/v1/rpc/market_recovery_ready`, {
    method: "GET", headers: { apikey:key, Authorization:`Bearer ${key}` }, signal:AbortSignal.timeout(15000),
  });
  if (!ready.ok || await ready.json() !== true)
    throw new Error("Required atomic submission, KYC, registration or payment migrations are unavailable. Review docs/incident-recovery-rollout.md.");
}
module.exports = { verifyCatalogueSchema };
if (require.main === module) {
  try { process.loadEnvFile?.('.env.local'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  verifyCatalogueSchema({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY })
    .then(() => console.log('Service catalogue and multiple-service database schema verified.'))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
