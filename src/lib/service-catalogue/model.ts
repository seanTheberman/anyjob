import { CATEGORIES, SUBCATEGORIES } from "../questionnaire/catalogue";
import { supportsOnlineWork } from "../questionnaire/questions";

export type ServiceCategory = {
  id: string; slug: string; name: string; color: string; icon: string; aliases?: string[];
  is_active: boolean; display_order: number; supports_online: boolean; updated_at?: string;
};
export type ServiceSubcategory = {
  icon?: string | null;
  id: string; slug: string; name: string; category_id: string; category_slug: string;
  is_active: boolean; display_order: number; supports_online: boolean; updated_at?: string;
};
export type ServiceCatalogue = { categories: ServiceCategory[]; subcategories: Record<string, ServiceSubcategory[]> };

const defaultIcons: Record<string, string> = {"menage": "spray-can", "bricolage": "hammer", "jardinage": "leaf", "demenagement": "truck", "enfants": "baby", "animaux": "paw-print", "informatique": "monitor-cog", "aide-domicile": "house-heart", "cours-particuliers": "graduation-cap", "hiver": "calendar-days"};

export const bundledCatalogue: ServiceCatalogue = {
  categories: CATEGORIES.map((c, i) => ({ ...c, icon: c.icon || defaultIcons[c.slug] || "sparkles", is_active: true, display_order: i + 1, supports_online: supportsOnlineWork(c.slug, `other-${c.slug}`) })),
  subcategories: Object.fromEntries(Object.entries(SUBCATEGORIES).map(([slug, items]) => [slug, items.map((s, i) => ({ ...s, category_slug: slug, is_active: true, display_order: i + 1, supports_online: supportsOnlineWork(slug, s.slug) }))])),
};

export function activeCatalogue(data: ServiceCatalogue): ServiceCatalogue {
  const categories = data.categories.filter(c => c.is_active);
  return { categories, subcategories: Object.fromEntries(categories.map(c => [c.slug, (data.subcategories[c.slug] || []).filter(s => s.is_active)])) };
}

export function allowsOnline(data: ServiceCatalogue, category: string, service: string) {
  if (category === "custom") return true;
  const parent = data.categories.find(c => c.slug === category);
  if (!parent?.is_active) return false;
  const child = data.subcategories[category]?.find(s => s.slug === service);
  return child ? child.is_active && child.supports_online : parent.supports_online;
}

export function isAvailableService(data: ServiceCatalogue, category: string, service: string) {
  if (category === "custom") return service === "custom-job";
  return data.categories.some(c => c.slug === category && c.is_active) &&
    (service === `other-${category}` || !!data.subcategories[category]?.some(s => s.slug === service && s.is_active));
}
