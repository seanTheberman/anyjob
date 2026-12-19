import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PublicPolicyPage } from "@/components/policies/PublicPolicyPage";
import { getCmsPolicyDocument } from "@/lib/cms/policy-content";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const document = await getCmsPolicyDocument("privacy-policy");
  return document ? { title: `${document.title} — AnyJob`, description: document.description } : {};
}

export default async function PrivacyPolicyPage() {
  const document = await getCmsPolicyDocument("privacy-policy");
  if (!document) notFound();

  return <PublicPolicyPage document={document} />;
}
