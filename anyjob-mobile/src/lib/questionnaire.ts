import catalogue from "./service-catalogue.json";
export type Category = {
  id: string;
  slug: string;
  name: string;
  color: string;
  icon?: string;
};

export type Subcategory = {
  id: string;
  slug: string;
  name: string;
  category_id: string;
};

export const CATEGORIES: Category[] = catalogue.categories;
export const SUBCATEGORIES: Record<string, Subcategory[]> = catalogue.subcategories;


export const SERVICE_TYPES = [
  { value: "one_time", label: "One time", description: "One-off service" },
  {
    value: "recurring",
    label: "Regular",
    description: "Recurring service (weekly, monthly...)",
  },
  { value: "emergency", label: "Emergency", description: "Immediate need" },
  { value: "project", label: "Project", description: "Multi-day project" },
];

export const URGENCY_OPTIONS = [
  { value: "asap", label: "As soon as possible" },
  { value: "this_week", label: "This week" },
  { value: "this_month", label: "This month" },
  { value: "flexible", label: "Flexible" },
];

export const DURATION_OPTIONS = [
  { value: 1, label: "1 hour" },
  { value: 2, label: "2 hours" },
  { value: 3, label: "3 hours" },
  { value: 4, label: "4 hours" },
  { value: 6, label: "6 hours" },
  { value: 8, label: "8 hours (1 day)" },
  { value: -1, label: "Multi-day" },
];

export const PEOPLE_OPTIONS = [
  { value: 1, label: "1 person" },
  { value: 2, label: "2 people" },
  { value: 3, label: "3 people" },
  { value: 4, label: "4+ people" },
];

export const BUDGET_OPTIONS = [
  { value: "0-50", label: "€0 - €50", min: 0, max: 50 },
  { value: "50-100", label: "€50 - €100", min: 50, max: 100 },
  { value: "100-200", label: "€100 - €200", min: 100, max: 200 },
  { value: "200-500", label: "€200 - €500", min: 200, max: 500 },
  { value: "500+", label: "€500+", min: 500, max: null },
];

const CATEGORY_ALIASES: Record<string, string> = {
  cleaning: "menage",
  handyman: "bricolage",
  gardening: "jardinage",
  moving: "demenagement",
  childcare: "enfants",
  "pet-care": "animaux",
  pets: "animaux",
  "it-support": "informatique",
  "home-help": "aide-domicile",
  tutoring: "cours-particuliers",
  winter: "hiver",
};

export function normalizeCategory(value?: string) {
  if (!value) return "";
  return CATEGORY_ALIASES[value] || (catalogue.categoryAliases as Record<string,string>)[value] || value;
}

export function categoryName(slug: string) {
  return (
    CATEGORIES.find((category) => category.slug === slug)?.name ||
    "Custom job request"
  );
}

export function subcategoryName(categorySlug: string, subcategorySlug: string) {
  if (subcategorySlug.startsWith("other-")) return "Other";
  return (
    SUBCATEGORIES[categorySlug]?.find(
      (subcategory) => subcategory.slug === subcategorySlug,
    )?.name || subcategorySlug
  );
}
