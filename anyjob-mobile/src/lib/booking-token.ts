// Money is in euro cents and rates in basis points until the display boundary.
export const FEE_KEY = "ireland_booking_fees_v1";
export type FeeRules = {
  rateBps: number;
  annualCents: number;
  bands: { from: number; fee: number }[];
};
export const DEFAULT_FEES: FeeRules = {
  rateBps: 1500,
  annualCents: 3999,
  bands: [295, 595, 795, 1295, 1595, 1795, 1995].map((fee, i) => ({ from: i * 3000, fee })),
};

export function parseFees(value: string | undefined): FeeRules {
  if (value === undefined) return DEFAULT_FEES;
  let rules: FeeRules;
  try {
    rules = JSON.parse(value);
  } catch {
    throw new Error("Invalid fee settings.");
  }
  const valid = (n: number, min = 0, max = 99999999) => Number.isSafeInteger(n) && n >= min && n <= max;
  if (!valid(rules?.rateBps, 1, 10000)) throw new Error("Platform rate must be between 0.01% and 100%.");
  if (!valid(rules.annualCents, 50)) throw new Error("Annual price must be at least €0.50.");
  if (
    !Array.isArray(rules.bands) ||
    !rules.bands.length ||
    rules.bands.length > 32 ||
    rules.bands.some(
      (b, i) => !valid(b?.from) || !valid(b?.fee) || (i ? b.from <= rules.bands[i - 1].from : b.from !== 0),
    )
  ) {
    throw new Error(
      "Start at €0 and enter increasing thresholds and non-negative fees with up to two decimals.",
    );
  }
  return {
    rateBps: rules.rateBps,
    annualCents: rules.annualCents,
    bands: rules.bands.map(({ from, fee }) => ({ from, fee })),
  };
}

export function feeDraft(rules: FeeRules) {
  return {
    rate: String(rules.rateBps / 100),
    annual: (rules.annualCents / 100).toFixed(2),
    bands: rules.bands.map((b) => ({ from: String(b.from / 100), fee: (b.fee / 100).toFixed(2) })),
  };
}
export type FeeDraft = ReturnType<typeof feeDraft>;
export function feesFromDraft(draft: FeeDraft) {
  function cents(s: string) {
    if (!/^\d+([.,]\d{1,2})?$/.test(s.trim()))
      throw new Error("Enter each amount and percentage with up to two decimals.");
    return Math.round(Number(s.replace(",", ".")) * 100);
  }
  return parseFees(
    JSON.stringify({
      rateBps: cents(draft.rate),
      annualCents: cents(draft.annual),
      bands: draft.bands.map((b) => ({ from: cents(b.from), fee: cents(b.fee) })),
    }),
  );
}

export type FeeContext = { rules: FeeRules; expiresAt: string | null; country?: string };
export function calculateBookingTokenBreakdown(amount: number, { rules, expiresAt, country }: FeeContext) {
  const quote = Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : 0;
  if (country && country.toUpperCase() !== "IE") {
    const fee = quote ? Math.max(2000, Math.round(quote / 5)) : 0;
    return {
      sellerQuote: quote / 100,
      onsiteDue: quote / 100,
      bookingToken: fee / 100,
      buyerTotal: (quote + fee) / 100,
      platformFee: fee / 100,
      connectionFee: 0,
      rateBps: 0,
      waived: false,
    };
  }
  const band = rules.bands.filter((b) => b.from <= quote).at(-1)!;
  const waived = !!expiresAt && Date.parse(expiresAt) > Date.now();
  const connection = waived || !quote ? 0 : band.fee;
  const platform = Math.round((quote * rules.rateBps) / 10000);
  return {
    sellerQuote: quote / 100,
    onsiteDue: quote / 100,
    bookingToken: (platform + connection) / 100,
    buyerTotal: (quote + platform + connection) / 100,
    platformFee: platform / 100,
    connectionFee: connection / 100,
    rateBps: rules.rateBps,
    waived,
  };
}
export type BookingTokenBreakdown = ReturnType<typeof calculateBookingTokenBreakdown>;

export function feeMetadata(b: BookingTokenBreakdown): Record<string, string> {
  if (!b.rateBps) return {};
  return {
    fee_version: "ie1",
    rate_bps: String(b.rateBps),
    connection_cents: String(Math.round(b.connectionFee * 100)),
    connection_waived: String(b.waived),
  };
}

export function formatMoney(amount: number, currency = "€") {
  return `${currency}${amount.toFixed(2)}`;
}
