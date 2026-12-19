import type { ServiceCategory } from "./model";

const CATEGORY_ALIASES: Record<string, string[]> = {
  "aide-domicile": ["home help", "home care", "aide domicile", "aide-domicile", "assistance", "healthcare"],
  animaux: ["pet", "pets", "animal", "animaux", "dog", "cat"],
  bricolage: ["handyman", "bricolage", "diy", "repair", "painting", "plumbing", "electrical"],
  "cours-particuliers": ["tutor", "tutoring", "teacher", "cours", "education", "lessons"],
  demenagement: ["moving", "mover", "demenagement", "déménagement", "transport"],
  enfants: ["child", "children", "childcare", "babysitter", "babysitting", "enfants"],
  hiver: ["winter", "hiver", "snow", "seasonal"],
  informatique: ["it", "tech", "computer", "informatique", "wifi", "software"],
  jardinage: ["garden", "gardening", "jardinage", "landscaping"],
  menage: ["cleaning", "cleaner", "menage", "ménage", "housekeeping"],
};


const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[-_]+/g, " ").trim();

// Prefer exact catalogue identities before legacy labels such as "IT" or "cat".
export function providerCategorySlug(value: string | null | undefined, categories: ServiceCategory[]): string {
  const normalized = normalize(value || "");
  if (!normalized) return "search";
  const exact = categories.find(c => [c.slug, c.name].some(label => normalize(label) === normalized));
  if (exact) return exact.slug;
  const historical = categories.find(c => c.aliases?.some(label => normalize(label) === normalized));
  if (historical) return historical.slug;
  const legacy = Object.entries(CATEGORY_ALIASES).find(([, aliases]) => aliases.some(alias =>
    ` ${normalized} `.includes(` ${normalize(alias)} `),
  ));
  return legacy?.[0] || "search";
}
