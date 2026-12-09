export const PROVIDER_QUOTE_TERMS_VERSION = "provider_quote_terms_v2";
export const PROVIDER_QUOTE_TERMS_PATH = "/terms-of-use";

export function providerQuoteTermsUrl(appUrl?: string | null) {
  const fallbackPath = PROVIDER_QUOTE_TERMS_PATH;
  if (!appUrl) return fallbackPath;
  return `${appUrl.replace(/\/$/, "")}${fallbackPath}`;
}
