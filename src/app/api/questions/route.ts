import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
export async function GET(request: NextRequest) {
  const category = request.nextUrl.searchParams.get("category_slug") || "";
  const subcategory = request.nextUrl.searchParams.get("subcategory_slug") || "";
  if (!/^[a-z0-9-]{1,80}$/.test(category) || (subcategory && !/^[a-z0-9-]{1,100}$/.test(subcategory))) return NextResponse.json({error:"Choose a valid service."},{status:400});
  const db = createAdminSupabaseClient() as any;
  const {data,error} = await db.from("service_questions").select("id,category_slug,subcategory_slug,question_key,label,field_type,placeholder,options,required,display_order,is_active").eq("category_slug",category).eq("is_active",true).order("display_order").order("id");
  if (error) return NextResponse.json({error:"Questions could not be loaded. Please retry."},{status:503});
  return NextResponse.json({questions:(data || []).filter((q:any)=>!q.subcategory_slug || q.subcategory_slug===subcategory)}, {headers:{"Cache-Control":"no-store"}});
}
