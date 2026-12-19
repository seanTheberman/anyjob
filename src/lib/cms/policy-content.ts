import "server-only";
import { cache } from "react";
import { readSettings } from "./read-settings";
import { POLICY_DOCUMENTS, getPolicySettingKeys, mergePolicySettings, type CmsPolicyDocument } from "./policy-definitions";

export const getPublicPolicies = cache(async () => {
  try {
    const settings = await readSettings(getPolicySettingKeys());
    return POLICY_DOCUMENTS.map(document => mergePolicySettings(settings, document));
  } catch (error) {
    console.warn("CMS policy settings unavailable", error);
    return POLICY_DOCUMENTS;
  }
});

export async function getCmsPolicyDocument(slug: CmsPolicyDocument["slug"]) {
  return (await getPublicPolicies()).find(document => document.slug === slug);
}
