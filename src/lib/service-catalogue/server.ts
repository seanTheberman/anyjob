import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { activeCatalogue, bundledCatalogue, type ServiceCatalogue, type ServiceCategory, type ServiceSubcategory } from "./model";

async function readRows<T>(db: any, table: string) {
  const data: T[] = [];
  const pageSize = 500;
  for (let start = 0; ; start += pageSize) {
    const page = await db.from(table).select("*").order("display_order").order("name").order("id").range(start, start + pageSize - 1);
    if (page.error) return { data, error: page.error };
    data.push(...(page.data || []));
    if ((page.data || []).length < pageSize) return { data, error: null };
  }
}

// Do not cache admin reads: an edit must be available to the next request.
export async function readServiceCatalogue(includeHidden = false, strict = false): Promise<ServiceCatalogue> {
  const db = createAdminSupabaseClient() as any;
  const [categories, services] = await Promise.all([
    readRows<ServiceCategory>(db, "service_categories"),
    readRows<ServiceSubcategory>(db, "service_subcategories"),
  ]);
  const error = categories.error || services.error;
  if (error) {
    // Keep old clients working during the migration; never hide other database failures.
    if (!strict && ["42P01", "PGRST205"].includes(error.code)) return bundledCatalogue;
    throw new Error("Service categories could not be loaded. Please retry or check the catalogue database migration.");
  }
  const data: ServiceCatalogue = {
    categories: categories.data as ServiceCategory[],
    subcategories: {},
  };
  for (const item of services.data as ServiceSubcategory[]) (data.subcategories[item.category_slug] ||= []).push(item);
  return includeHidden ? data : activeCatalogue(data);
}
