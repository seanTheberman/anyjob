export type CmsPolicyBlock = {
  key: string;
  title: string;
  body: string;
};

export type CmsPolicySlug = "terms-of-use" | "privacy-policy" | "cookie-policy" | "fee-policy";

export type CmsPolicyDocument = {
  slug: CmsPolicySlug;
  path: string;
  title: string;
  description: string;
  updatedLabel: string;
  blocks: CmsPolicyBlock[];
};
