import { getAdminApiUser, adminForbidden, logAdminAction } from "@/lib/auth/admin-api";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { readServiceCatalogue } from "@/lib/service-catalogue/server";
import { catalogueWriteSchema } from "@/lib/service-catalogue/schema";

export async function GET() {
  if (!await getAdminApiUser()) return adminForbidden();
  try { return Response.json(await readServiceCatalogue(true, true), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ error: (error as Error).message }, { status: 503 }); }
}

export async function POST(request: Request) {
  const admin = await getAdminApiUser();
  if (!admin) return adminForbidden();
  const parsed = catalogueWriteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { kind, id, updated_at, ...values } = parsed.data;
  if (id && !updated_at) return Response.json({ error: "Reload this item before editing it." }, { status: 409 });
  const db = createAdminSupabaseClient() as any;
  const table = kind === "category" ? "service_categories" : "service_subcategories";
  if (kind === "subcategory") {
    const { data: parent, error } = await db.from("service_categories").select("id,is_active").eq("slug", parsed.data.category_slug).maybeSingle();
    if (error) return Response.json({ error: "Could not check the parent category. Please retry." }, { status: 503 });
    if (!parent) return Response.json({ error: "Choose an existing parent category." }, { status: 400 });
    Object.assign(values, { category_id: parent.id });
  }
  if (id) {
    const { data: previous, error } = await db.from(table).select("*").eq("id", id).maybeSingle();
    if (error) return Response.json({ error: "Could not load the item. Please retry." }, { status: 503 });
    if (!previous) return Response.json({ error: "This item no longer exists. Reload the list." }, { status: 404 });
    if (previous.slug !== values.slug || (kind === "subcategory" && previous.category_slug !== parsed.data.category_slug)) {
      return Response.json({ error: "Existing references and parent categories cannot change because jobs and questions use them." }, { status: 400 });
    }
  }
  const query = id ? db.from(table).update(values).eq("id", id).eq("updated_at", updated_at!) : db.from(table).insert(values);
  const { data, error } = await query.select("*").single();
  if (error) {
    const status = ["23505", "PGRST116"].includes(error.code) ? 409 : 503;
    const message = error.code === "23505" ? "That name or reference already exists in this category. Choose a different one." : error.code === "PGRST116" ? "Someone edited this item. Reload it before saving again." : "Could not save the category. Please retry or check the catalogue database migration.";
    return Response.json({ error: message }, { status });
  }
  await logAdminAction({ actorId: admin.id, action: `${table}.${id ? "update" : "create"}`, targetType: kind, targetId: data.id, metadata: { slug: data.slug, name: data.name, is_active: data.is_active } });
  return Response.json({ item: data, message: `${kind === "category" ? "Category" : "Subcategory"} saved.` });
}
