import type { CmsPolicyBlock, CmsPolicyDocument, CmsPolicySlug } from "./policies/types";
import { COOKIE_POLICY_DOCUMENT } from "./policies/cookie-policy";
import { FEE_POLICY_DOCUMENT } from "./policies/fee-policy";
import { PRIVACY_POLICY_DOCUMENT } from "./policies/privacy-policy";
import { TERMS_POLICY_DOCUMENT } from "./policies/terms-and-conditions";

export type { CmsPolicyBlock, CmsPolicyDocument, CmsPolicySlug };

export const POLICY_DOCUMENTS: CmsPolicyDocument[] = [
  TERMS_POLICY_DOCUMENT,
  PRIVACY_POLICY_DOCUMENT,
  COOKIE_POLICY_DOCUMENT,
  FEE_POLICY_DOCUMENT,
];

export function policySettingKey(documentSlug: string, blockKey: string) {
  return `cms_policy_${documentSlug}_${blockKey}`.replace(/[^a-zA-Z0-9_]+/g, "_").toLowerCase();
}

export function policyFields(document: CmsPolicyDocument) {
  const field = (key: string, label: string, fallback: string, rows = 1) => ({
    key: policySettingKey(document.slug, key),
    label,
    fallback,
    rows,
  });
  return [
    field("page_title", "Page title", document.title),
    field("description", "Introduction", document.description, 3),
    field("updated_label", "Last updated label (optional)", document.updatedLabel),
    ...document.blocks.flatMap((block, index) => [
      field(block.key + "_heading", `Section ${index + 1} heading`, block.title),
      field(block.key, `Section ${index + 1} content`, block.body, 6),
    ]),
  ];
}

export function getPolicySettingKeys() {
  return POLICY_DOCUMENTS.flatMap((document) => policyFields(document).map((field) => field.key));
}

export function mergePolicySettings(
  settings: Map<string, string | null | undefined>,
  document: CmsPolicyDocument,
): CmsPolicyDocument {
  function read(key: string, fallback: string) {
    const value = settings.get(policySettingKey(document.slug, key))?.trim();
    return value && value !== "Default policy" ? value : fallback;
  }
  return {
    ...document,
    title: read("page_title", document.title),
    description: read("description", document.description),
    updatedLabel: read("updated_label", document.updatedLabel),
    blocks: document.blocks.map((block) => ({
      ...block,
      title: read(block.key + "_heading", block.title),
      body: read(block.key, block.body),
    })),
  };
}
