import { POLICY_DOCUMENTS, policySettingKey } from "./policy-definitions";

export const SOCIAL_LINKS = [
  { key: "footer_social_twitter", label: "X / Twitter", hosts: ["twitter.com", "x.com"] },
  { key: "footer_social_facebook", label: "Facebook", hosts: ["facebook.com"] },
  { key: "footer_social_instagram", label: "Instagram", hosts: ["instagram.com"] },
  { key: "footer_social_linkedin", label: "LinkedIn", hosts: ["linkedin.com"] },
];

export function validSocialLink(link: typeof SOCIAL_LINKS[number], value: string) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      link.hosts.some(host => url.hostname === host || url.hostname.endsWith("." + host));
  } catch {
    return false;
  }
}

export const footerKeys = [
  ...SOCIAL_LINKS.map(link => link.key),
  ...POLICY_DOCUMENTS.map(doc => policySettingKey(doc.slug, "page_title")),
];

export function footerContent(settings: Map<string, string>) {
  return {
    social: SOCIAL_LINKS.flatMap(link => {
      const href = settings.get(link.key)?.trim() ?? `https://${link.hosts[0]}`;
      return href && validSocialLink(link, href) ? [{ label: link.label, href }] : [];
    }),
    policies: POLICY_DOCUMENTS.map(doc => ({
      label: settings.get(policySettingKey(doc.slug, "page_title"))?.trim() || doc.title,
      href: doc.path,
    })),
  };
}
