export const MARKETPLACE_RUNTIME_SETTING_KEYS = {
  providerResponseSlaHours: "runtime_provider_response_sla_hours",
  autoMatchRadiusKm: "runtime_auto_match_radius_km",
  disputeEscalationHours: "runtime_dispute_escalation_hours",
  providerKycRequiredBeforeQuoting: "runtime_provider_kyc_required_before_quoting",
  buyerKycRequiredBeforeProviderQuotes: "runtime_buyer_kyc_required_before_provider_quotes",
  buyerKycRequiredBeforeQuoteAcceptance: "runtime_buyer_kyc_required_before_quote_acceptance",
  clientBookingRemindersEnabled: "runtime_client_booking_reminders_enabled",
  providerJobAlertsEnabled: "runtime_provider_job_alerts_enabled",
  adminRiskDigestEnabled: "runtime_admin_risk_digest_enabled",
  supportSlaAlertsEnabled: "runtime_support_sla_alerts_enabled",
} as const;

export type MarketplaceRuntimeSettings = {
  providerResponseSlaHours: number;
  autoMatchRadiusKm: number;
  disputeEscalationHours: number;
  providerKycRequiredBeforeQuoting: boolean;
  buyerKycRequiredBeforeProviderQuotes: boolean;
  buyerKycRequiredBeforeQuoteAcceptance: boolean;
  clientBookingRemindersEnabled: boolean;
  providerJobAlertsEnabled: boolean;
  adminRiskDigestEnabled: boolean;
  supportSlaAlertsEnabled: boolean;
};

export const DEFAULT_MARKETPLACE_RUNTIME_SETTINGS: MarketplaceRuntimeSettings = {
  providerResponseSlaHours: 24,
  autoMatchRadiusKm: 50,
  disputeEscalationHours: 72,
  providerKycRequiredBeforeQuoting: true,
  buyerKycRequiredBeforeProviderQuotes: true,
  buyerKycRequiredBeforeQuoteAcceptance: true,
  clientBookingRemindersEnabled: true,
  providerJobAlertsEnabled: true,
  adminRiskDigestEnabled: true,
  supportSlaAlertsEnabled: true,
};

const booleanKeys = new Set<string>([
  MARKETPLACE_RUNTIME_SETTING_KEYS.providerKycRequiredBeforeQuoting,
  MARKETPLACE_RUNTIME_SETTING_KEYS.buyerKycRequiredBeforeProviderQuotes,
  MARKETPLACE_RUNTIME_SETTING_KEYS.buyerKycRequiredBeforeQuoteAcceptance,
  MARKETPLACE_RUNTIME_SETTING_KEYS.clientBookingRemindersEnabled,
  MARKETPLACE_RUNTIME_SETTING_KEYS.providerJobAlertsEnabled,
  MARKETPLACE_RUNTIME_SETTING_KEYS.adminRiskDigestEnabled,
  MARKETPLACE_RUNTIME_SETTING_KEYS.supportSlaAlertsEnabled,
]);

const numericRanges = new Map<string, [number, number]>([
  [MARKETPLACE_RUNTIME_SETTING_KEYS.providerResponseSlaHours, [1, 168]],
  [MARKETPLACE_RUNTIME_SETTING_KEYS.autoMatchRadiusKm, [1, 250]],
  [MARKETPLACE_RUNTIME_SETTING_KEYS.disputeEscalationHours, [1, 720]],
]);

function boolValue(value: string | null | undefined, fallback: boolean) {
  if (value == null || value === "") return fallback;
  return ["true", "1", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function numberValue(value: string | null | undefined, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : fallback;
}

export function parseMarketplaceRuntimeSettings(values: Map<string, string | null | undefined>): MarketplaceRuntimeSettings {
  const keys = MARKETPLACE_RUNTIME_SETTING_KEYS;
  const defaults = DEFAULT_MARKETPLACE_RUNTIME_SETTINGS;
  return {
    providerResponseSlaHours: numberValue(values.get(keys.providerResponseSlaHours), defaults.providerResponseSlaHours, 1, 168),
    autoMatchRadiusKm: numberValue(values.get(keys.autoMatchRadiusKm), defaults.autoMatchRadiusKm, 1, 250),
    disputeEscalationHours: numberValue(values.get(keys.disputeEscalationHours), defaults.disputeEscalationHours, 1, 720),
    providerKycRequiredBeforeQuoting: boolValue(values.get(keys.providerKycRequiredBeforeQuoting), defaults.providerKycRequiredBeforeQuoting),
    buyerKycRequiredBeforeProviderQuotes: boolValue(values.get(keys.buyerKycRequiredBeforeProviderQuotes), defaults.buyerKycRequiredBeforeProviderQuotes),
    buyerKycRequiredBeforeQuoteAcceptance: boolValue(values.get(keys.buyerKycRequiredBeforeQuoteAcceptance), defaults.buyerKycRequiredBeforeQuoteAcceptance),
    clientBookingRemindersEnabled: boolValue(values.get(keys.clientBookingRemindersEnabled), defaults.clientBookingRemindersEnabled),
    providerJobAlertsEnabled: boolValue(values.get(keys.providerJobAlertsEnabled), defaults.providerJobAlertsEnabled),
    adminRiskDigestEnabled: boolValue(values.get(keys.adminRiskDigestEnabled), defaults.adminRiskDigestEnabled),
    supportSlaAlertsEnabled: boolValue(values.get(keys.supportSlaAlertsEnabled), defaults.supportSlaAlertsEnabled),
  };
}

export function validateMarketplaceRuntimeSetting(key: string, value: string) {
  if (booleanKeys.has(key)) {
    return value === "true" || value === "false" ? null : "must be true or false";
  }
  const range = numericRanges.get(key);
  if (!range) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= range[0] && parsed <= range[1]
    ? null
    : `must be between ${range[0]} and ${range[1]}`;
}

export const MARKETPLACE_RUNTIME_KEYS = new Set<string>(Object.values(MARKETPLACE_RUNTIME_SETTING_KEYS));
