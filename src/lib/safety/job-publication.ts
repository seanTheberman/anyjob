// Initial rollout is limited to catalogue-based household jobs. The DB makes
// the final decision in the insert transaction after verifying account state.
const household = new Set([
  "menage",
  "bricolage",
  "jardinage",
  "demenagement",
  "hiver",
  "furniture-assembly",
  "mounting",
]);
const contact =
  /@|(?:https?:\/\/|www\.)|\b(?:whats?app|telegram|snapchat|instagram|signal me|email me|call me|text me|contact me|phone me)\b|\b[\w-]+\.(?:ie|com|net|org|co|me|io|uk)\b|(?:\d[\s().+/-]*){7}|\b[A-Z]\d[\dW]\s*[A-Z0-9]{4}\b/i;
const review =
  /[<>\u200b-\u200f\u202a-\u202e\u2060\ufeff]|\b(?:weapons?|firearms?|ammunition|guns?|explosives?|illegal|drugs?|cocaine|cannabis|nude|sexual|escort|gambling|crypto|bitcoin|gift cards?|wire transfer|bank transfer|cash only|pay upfront|gas leak|asbestos|medical emergency|lock picking)\b/i;

export function publicationCandidate(input: {
  category: string;
  services: string[];
  serviceType: string;
  urgency: string;
  visibility: string;
  mode: string;
  version: unknown;
  imageCount: unknown;
  tags: unknown;
  hasTarget: boolean;
  description: string;
  equipment: string;
  city: string;
  answers: Array<{ answer: string | boolean }>;
  date: string;
  duration: number;
  reviewAccount: boolean;
  emailConfirmed: boolean;
}) {
  if (
    input.visibility !== "public" ||
    input.hasTarget ||
    input.version !== 1 ||
    input.imageCount !== 0 ||
    input.reviewAccount ||
    !input.emailConfirmed ||
    input.mode !== "in_person" ||
    !household.has(input.category) ||
    !input.services.length ||
    input.services.some((s) => s.startsWith("other-")) ||
    (input.tags != null && (!Array.isArray(input.tags) || input.tags.length)) ||
    !["one_time", "recurring", "emergency", "project"].includes(input.serviceType) ||
    !["asap", "this_week", "this_month", "flexible"].includes(input.urgency) ||
    ![1, 2, 3, 4, 6, 8, -1].includes(input.duration) ||
    input.description.length > 2000 ||
    input.equipment.length > 300 ||
    input.city.length > 100
  )
    return false;
  const date = new Date(input.date + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.date) return false;
  const content = [input.description, input.equipment, input.city, ...input.answers.map((a) => a.answer)]
    .join(" ")
    .normalize("NFKC");
  return !contact.test(content) && !review.test(content);
}
