import { z } from "zod";
import { CATEGORIES, SUBCATEGORIES } from "@/lib/questionnaire/catalogue";

export function createQuestionSchema(catalogue = { categories: CATEGORIES, subcategories: SUBCATEGORIES }) {
 const CATEGORIES = catalogue.categories, SUBCATEGORIES = catalogue.subcategories;
 return z.object({
  id: z.string().uuid().optional(), updated_at: z.string().datetime({offset:true}).optional(), category_slug: z.string().regex(/^[a-z0-9-]{1,80}$/), subcategory_slug: z.string().regex(/^[a-z0-9-]{1,100}$/).nullable(),
  question_key: z.string().regex(/^[a-z0-9_]{1,80}$/), label: z.string().trim().min(1).max(250), field_type: z.enum(["text","textarea","number","select","toggle"]),
  placeholder: z.string().max(250).nullable(), options: z.array(z.string().trim().min(1).max(150)).max(30).nullable(), required: z.boolean(), display_order: z.number().int().min(0).max(999), is_active: z.boolean(),
  excluded_subcategory_slugs: z.array(z.string().max(100)).max(250).default([]),
}).superRefine((q, ctx) => {
  if (!CATEGORIES.some(c => c.slug === q.category_slug) && q.category_slug !== "custom") ctx.addIssue({code:"custom",path:["category_slug"],message:"Choose an existing service category."});
  const validService = (slug:string) => SUBCATEGORIES[q.category_slug]?.some(s => s.slug === slug) || slug === `other-${q.category_slug}` || (q.category_slug === "custom" && slug === "custom-job");
  if (q.subcategory_slug && !validService(q.subcategory_slug)) ctx.addIssue({code:"custom",path:["subcategory_slug"],message:"That service does not belong to the selected category."});
  if (q.excluded_subcategory_slugs.some(s => !validService(s))) ctx.addIssue({code:"custom",path:["excluded_subcategory_slugs"],message:"Excluded services must belong to this category."});
  if (q.field_type === "select" && (!q.options?.length || new Set(q.options).size !== q.options.length)) ctx.addIssue({code:"custom",path:["options"],message:"Select questions need unique answer options."});
});
}
export const questionSchema = createQuestionSchema();
export function questionValidationMessage(error: z.ZodError) {
  const issue = error.issues[0];
  return `${issue?.path.join(".") || "question"}: ${issue?.message || "Invalid value."}`;
}
