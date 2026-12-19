import { z } from "zod";

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase words separated by hyphens.").max(80)
  .refine(s => s !== "custom" && s !== "custom-job" && !s.startsWith("other-"), "This reference is reserved.");
const fields = {
  slug, name: z.string().trim().min(2).max(100), is_active: z.boolean(),
  display_order: z.number().int().min(0).max(9999), supports_online: z.boolean(),
  id: z.string().max(120).optional(), updated_at: z.string().datetime({ offset: true }).optional(),
};
export const catalogueWriteSchema = z.discriminatedUnion("kind", [
  z.object({ ...fields, kind: z.literal("category"), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), icon: z.enum(["sparkles", "hammer", "wrench", "leaf", "truck", "spray-can", "baby", "paw-print", "monitor-cog", "house-heart", "graduation-cap", "briefcase", "calendar-days", "users", "star"]) }),
  z.object({ ...fields, kind: z.literal("subcategory"), category_slug: slug }),
]);
export function categorySlug(name: string) {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80).replace(/-$/g, "");
}
