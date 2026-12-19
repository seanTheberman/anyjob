export type ServiceSelection = { subcategory_slug?: string; subcategory_slugs?: string[] };
export const MAX_SELECTED_SERVICES = 64;
export function selectedServiceSlugs(selection: ServiceSelection): string[] {
  return [...new Set(selection.subcategory_slugs ?? (selection.subcategory_slug ? [selection.subcategory_slug] : []))];
}
export function serviceSelection(slugs: string[]) {
  const unique = [...new Set(slugs)];
  return { subcategory_slug: unique[0] || "", subcategory_slugs: unique };
}
export function toggleServiceSelection(selection: ServiceSelection, slug: string) {
  const current = selectedServiceSlugs(selection);
  return serviceSelection(current.includes(slug) ? current.filter(item => item !== slug) : [...current, slug]);
}
export function serviceQuestionQuery(category: string, services: string[]) {
  const query = new URLSearchParams({ category_slug: category });
  for (const service of services) query.append("subcategory_slug", service);
  return query.toString();
}
