import type { CmsPolicyDocument } from "./types";
import { TERMS_BLOCKS_PART_1 } from "./terms-and-conditions-part1";
import { TERMS_BLOCKS_PART_2 } from "./terms-and-conditions-part2";

export const TERMS_POLICY_DOCUMENT: CmsPolicyDocument = {
  slug: "terms-of-use",
  path: "/terms-of-use",
  title: "Terms and Conditions",
  description:
    "Welcome to AnyJob.ie. Please read these Terms and Conditions carefully before using our Platform. By registering an account or using our services, you agree to be legally bound by these Terms.",
  updatedLabel: "Last Updated: 23 December 2026 | Effective Date: 23 December 2026",
  blocks: [...TERMS_BLOCKS_PART_1, ...TERMS_BLOCKS_PART_2],
};
