"use client";

import { JOB_POSTING_TERMS_PATH } from "@/lib/legal/job-posting-terms";

export function JobPostingTerms({ checked, onChange, disabled = false }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm leading-6 text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
      <input
        type="checkbox"
        name="terms_accepted"
        required
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 accent-red-600"
      />
      <span>
        I agree to the AnyJob{" "}
        <a href={JOB_POSTING_TERMS_PATH} target="_blank" rel="noopener noreferrer" className="font-semibold text-red-600 underline">
          Terms &amp; Conditions
        </a>{" "}
        for this job post.
      </span>
    </label>
  );
}
