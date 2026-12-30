export function VerificationPhone({ role }: { role: "buyer" | "provider" }) {
  return (
    <details className="mb-5 hidden rounded-xl border border-slate-200 p-4 text-sm md:block">
      <summary className="cursor-pointer font-semibold">Continue on your phone</summary>
      <div className="mt-2 flex items-center gap-4">
        <img
          src={`/verify-${role}.svg`}
          alt="Scan to open AnyJob verification on your phone"
          width={164}
          height={164}
        />
        <p>
          Scan with your phone camera. Check that the link opens www.anyjob.ie and sign in to the same
          account. Capture both ID sides and your selfie video. Refresh this page after uploading. Only saved
          uploads carry over.
        </p>
      </div>
    </details>
  );
}
