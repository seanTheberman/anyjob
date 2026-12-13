import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminForbidden, getAdminApiUser, logAdminAction } from "@/lib/auth/admin-api";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
const schema = z.object({
  id: z.string().uuid().optional(), category_slug: z.string().regex(/^[a-z0-9-]{1,80}$/), subcategory_slug: z.string().regex(/^[a-z0-9-]{1,100}$/).nullable(),
  question_key: z.string().regex(/^[a-z0-9_]{1,80}$/), label: z.string().trim().min(1).max(250), field_type: z.enum(["text","textarea","number","select","toggle"]),
  placeholder: z.string().max(250).nullable(), options: z.array(z.string().trim().min(1).max(150)).max(30).nullable(), required: z.boolean(), display_order: z.number().int().min(0).max(999), is_active: z.boolean(),
}).refine(q => q.field_type !== "select" || (q.options && q.options.length > 0 && new Set(q.options).size === q.options.length), "Select questions need unique answer options.");
export async function GET() {
  if (!await getAdminApiUser()) return adminForbidden();
  const db = createAdminSupabaseClient() as any;
  const {data,error} = await db.from("service_questions").select("*").order("category_slug").order("display_order");
  return error ? NextResponse.json({error:"Could not load questions."},{status:500}) : NextResponse.json({questions:data});
}
export async function POST(request: NextRequest) {
  const admin = await getAdminApiUser(); if (!admin) return adminForbidden();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({error: parsed.error.issues[0]?.message || "Invalid question."},{status:400});
  const {id,...values} = parsed.data;
  const db = createAdminSupabaseClient() as any;
  const query = id ? db.from("service_questions").update({...values,updated_at:new Date().toISOString()}).eq("id",id) : db.from("service_questions").insert(values);
  const {data,error} = await query.select("*").single();
  if (error) return NextResponse.json({error:error.code === "23505" ? "That question key already exists in this category." : "Could not save question."},{status:error.code === "23505" ? 409 : 500});
  await logAdminAction({actorId:admin.id, action:id ? "service_questions.update" : "service_questions.create", targetType:"service_question",targetId:data.id});
  return NextResponse.json({question:data});
}
