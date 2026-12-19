import { NextRequest, NextResponse } from "next/server";
import { createQuestionSchema, questionValidationMessage } from "@/lib/admin/service-questions";
import { adminForbidden, getAdminApiUser, logAdminAction } from "@/lib/auth/admin-api";
import { readServiceCatalogue } from "@/lib/service-catalogue/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
export async function GET() {
  if (!await getAdminApiUser()) return adminForbidden();
  const db = createAdminSupabaseClient() as any;
  const {data,error} = await db.from("service_questions").select("*").order("category_slug").order("display_order");
  if (error) return NextResponse.json({error:"Could not load questions."},{status:500});
  try { return NextResponse.json({questions:data, catalogue: await readServiceCatalogue(true)}); }
  catch { return NextResponse.json({error:"Could not load service categories. Please retry."},{status:503}); }
}
export async function POST(request: NextRequest) {
  const admin = await getAdminApiUser(); if (!admin) return adminForbidden();
  let catalogue;
  try { catalogue = await readServiceCatalogue(true); } catch { return NextResponse.json({error:"Could not load service categories. Please retry."},{status:503}); }
  const parsed = createQuestionSchema(catalogue).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({error: questionValidationMessage(parsed.error)},{status:400});
  const {id,updated_at,...values} = parsed.data;
  const db = createAdminSupabaseClient() as any;
  let query = id ? db.from("service_questions").update({...values,updated_at:new Date().toISOString()}).eq("id",id) : db.from("service_questions").insert(values);
  if(id && updated_at) query=query.eq("updated_at",updated_at);
  const {data,error} = await query.select("*").single();
  if(error?.code === "PGRST116") return NextResponse.json({error:"This question changed or was removed. Select it again to load the latest version before saving."},{status:409});
  if (error) return NextResponse.json({error:error.code === "23505" ? "That question key already exists in this category." : "Could not save question."},{status:error.code === "23505" ? 409 : 500});
  await logAdminAction({actorId:admin.id, action:id ? "service_questions.update" : "service_questions.create", targetType:"service_question",targetId:data.id});
  return NextResponse.json({question:data});
}
