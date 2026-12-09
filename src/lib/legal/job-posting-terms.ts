export const JOB_POSTING_TERMS_VERSION = "job_posting_terms_v1";
export const JOB_POSTING_TERMS_PATH = "/terms-of-use";

export function validateJobPostingTerms(body: Record<string, unknown>) {
  if (body.terms_accepted !== true) {
    return { status: 400, error: "You must agree to the Terms & Conditions before posting a job." };
  }
  if (body.terms_version !== JOB_POSTING_TERMS_VERSION) {
    return { status: 409, error: "The terms have changed. Refresh and agree to the latest Terms & Conditions before posting." };
  }
  return null;
}

export function jobPostingTermsRecord() {
  return {
    terms_accepted_at: new Date().toISOString(),
    terms_version: JOB_POSTING_TERMS_VERSION,
    terms_url: JOB_POSTING_TERMS_PATH,
  };
}
