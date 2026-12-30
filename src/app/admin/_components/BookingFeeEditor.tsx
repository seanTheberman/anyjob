import { useState } from "react";
import {
  calculateBookingTokenBreakdown,
  feesFromDraft,
  formatMoney,
  type FeeDraft,
} from "@/lib/booking-token";

export function BookingFeeEditor({ value, change }: { value: FeeDraft; change: (next: FeeDraft) => void }) {
  const [quote, setQuote] = useState("100");
  const input =
    "mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-base font-medium text-slate-950";
  function update(index: number, field: "from" | "fee", text: string) {
    change({ ...value, bands: value.bands.map((b, i) => (i === index ? { ...b, [field]: text } : b)) });
  }
  let preview;
  try {
    const rules = feesFromDraft(value);
    const b = calculateBookingTokenBreakdown(Number(quote), { rules, expiresAt: null });
    preview = (
      <>
        Online fee <strong>{formatMoney(b.bookingToken)}</strong> · With pass{" "}
        <strong>{formatMoney(b.platformFee)}</strong> · Provider receives {formatMoney(b.onsiteDue)}
      </>
    );
  } catch (e) {
    preview = <span className="text-red-700">{(e as Error).message}</span>;
  }
  return (
    <fieldset className="mb-7 border-b border-slate-200 pb-6 text-sm text-slate-700">
      <legend className="text-lg font-semibold text-slate-950">Ireland booking fees</legend>
      <p className="my-2">
        Buyers pay the platform fee plus one connection fee. The annual pass waives only the connection fee.
        Changes apply to new checkouts on web, iOS and Android.
      </p>
      <div className="grid max-w-xl grid-cols-2 gap-3 font-semibold">
        <label>
          Platform fee (%)
          <input
            className={input}
            inputMode="decimal"
            value={value.rate}
            onChange={(e) => change({ ...value, rate: e.target.value })}
          />
        </label>
        <label>
          Annual pass (€)
          <input
            className={input}
            inputMode="decimal"
            value={value.annual}
            onChange={(e) => change({ ...value, annual: e.target.value })}
          />
        </label>
      </div>
      <p className="mt-5 mb-2">
        Each price band includes its starting value and ends where the next one starts. The last band has no
        upper limit.
      </p>
      <div className="max-w-xl space-y-1">
        <div className="grid grid-cols-[1fr_1fr_4rem] gap-3 font-semibold">
          <span>Job from (€)</span>
          <span>Connection (€)</span>
        </div>
        {value.bands.map((band, i) => (
          <div className="grid grid-cols-[1fr_1fr_4rem] items-center gap-3" key={i}>
            <input
              aria-label={`Band ${i + 1} from`}
              inputMode="decimal"
              className={input + " disabled:bg-slate-100"}
              disabled={!i}
              value={band.from}
              onChange={(e) => update(i, "from", e.target.value)}
            />
            <input
              aria-label={`Band ${i + 1} fee`}
              inputMode="decimal"
              className={input}
              value={band.fee}
              onChange={(e) => update(i, "fee", e.target.value)}
            />
            {i > 0 && (
              <button
                type="button"
                aria-label={`Remove band ${i + 1}`}
                className="text-red-700"
                onClick={() => change({ ...value, bands: value.bands.filter((_, j) => j !== i) })}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="py-3 font-semibold text-blue-700"
          disabled={value.bands.length >= 32}
          onClick={() => change({ ...value, bands: [...value.bands, { from: "", fee: "" }] })}
        >
          + Add price band
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-4 rounded-lg bg-slate-50 p-4">
        <label className="w-36">
          Test quote (€)
          <input
            type="number"
            min="0"
            className={input}
            value={quote}
            onChange={(e) => setQuote(e.target.value)}
          />
        </label>
        <output>{preview}</output>
      </div>
    </fieldset>
  );
}
