import { catalogueWriteSchema } from "@/lib/service-catalogue/schema";
import { z } from "zod";
import { NextRequest, NextResponse } from "next/server";
import { createQuestionSchema, questionValidationMessage } from "./service-questions";

const ids = z.array(z.string().uuid()).min(1).max(25);
const reason = z.string().trim().min(1).max(2000);
export class AssistantActionError extends Error {
  constructor(message: string, public status = 400, public code = "INVALID_ACTION") { super(message); }
}
const registry = {
  service_category:{description:"Add or edit a service category or subcategory. Read service_catalogue first. values={kind:category|subcategory,name,slug,is_active,display_order,supports_online,color:#RRGGBB,icon:sparkles}. Subcategories require category_slug instead of colour/icon. Updates require exact id and updated_at from service_catalogue; never change existing slug or parent. Hide with is_active:false, never delete. Do not invent whether a service can be performed remotely.",schema:catalogueWriteSchema,run:async(r:NextRequest)=>(await import("@/app/api/admin/service-categories/route")).POST(r)},
  notification_retry:{description:"Retry one failed notification dispatch; read notification_dispatch_events first. values={dispatchId}. Only dead-letter events can be requeued; sent or processing notifications cannot be changed.",schema:z.strictObject({dispatchId:z.string().uuid()}),run:async(r:NextRequest)=>{
    const {dispatchId}=await r.json();
    const admin=await (await import("@/lib/auth/admin-api")).getAdminApiUser();
    if(!admin) return NextResponse.json({error:"Admin authorization required"},{status:403});
    try{const queued=await (await import("@/app/admin/_lib/admin-notifications")).queueFailedNotification(dispatchId,admin.id);
      return queued ? NextResponse.json({message:"Failed notification queued for retry."}) : NextResponse.json({error:"This notification is not in the failed queue. It may already have been retried."},{status:409});}
    catch(error){return NextResponse.json({error:error instanceof Error ? error.message : "Could not queue notification."},{status:409});}
  }},
  jobs: { description: "Approve, reject, request information, expire, cancel, start or complete a job using its existing workflow. values={jobId,source:service_inquiry|business_work_post,action,reason?}.", schema: z.strictObject({jobId:z.string().uuid(),source:z.enum(["service_inquiry","business_work_post"]),action:z.enum(["approve","request_info","mark_live","start","complete","reject","cancel","expire"]),reason:reason.optional()}), run: async (r:NextRequest) => (await import("@/app/api/admin/jobs/actions/route")).POST(r) },
  users: { description: "Block, unblock, suspend, unsuspend or watchlist users. values={userIds:[id],action}.", schema:z.strictObject({userIds:ids,action:z.enum(["watchlist","suspend","block","unsuspend","unblock"])}),run:async(r:NextRequest)=>(await import("@/app/api/admin/users/actions/route")).POST(r) },
  kyc: { description:"Review providers with normal document validation and notifications. values={providerIds:[id],action:approve|request_docs|reject|suspend,reason}.",schema:z.strictObject({providerIds:ids,action:z.enum(["approve","request_docs","reject","suspend"]),reason}),run:async(r:NextRequest)=>(await import("@/app/api/admin/providers/kyc/route")).POST(r) },
  businesses:{description:"Approve, reject, suspend or request business documents. values={businessIds:[id],action,reason}.",schema:z.strictObject({businessIds:ids,action:z.enum(["approve","reject","suspend","request_docs"]),reason}),run:async(r:NextRequest)=>(await import("@/app/api/admin/businesses/review/route")).POST(r)},
  support:{description:"Reply to/assign a support ticket, add internal notes or set priority/status. values={ticketId,response?,internalNote?,assignToMe?,priority?,status?}.",schema:z.strictObject({ticketId:z.string().uuid(),response:z.string().trim().min(1).max(5000).optional(),internalNote:z.boolean().optional(),assignToMe:z.boolean().optional(),priority:z.enum(["low","normal","high","urgent"]).optional(),status:z.enum(["open","in_progress","waiting_user","resolved","closed"]).optional()}),run:async(r:NextRequest)=>(await import("@/app/api/admin/support/tickets/route")).PATCH(r)},
  safety:{description:"Update a safety report. values={reportId,status:open|reviewing|actioned|dismissed}.",schema:z.strictObject({reportId:z.string().uuid(),status:z.enum(["open","reviewing","actioned","dismissed"])}),run:async(r:NextRequest)=>(await import("@/app/api/admin/safety/reports/route")).PATCH(r)},
  reviews:{description:"Remove a reported review with a reason, recalculating ratings. values={reviewId,reason}.",schema:z.strictObject({reviewId:z.string().uuid(),reason}),run:async(r:NextRequest)=>(await import("@/app/api/admin/reviews/route")).DELETE(r)},
  content:{description:"Draft, publish or roll back web/mobile copy. Read app_content_entries first for exact keys. values={action:draft|publish,entries:[{key,value}]} or {action:rollback,batchId}.",schema:z.discriminatedUnion("action",[z.strictObject({action:z.enum(["draft","publish"]),entries:z.array(z.strictObject({key:z.string().min(1),value:z.string().max(4000)})).min(1).max(30)}),z.strictObject({action:z.literal("rollback"),batchId:z.string().uuid()})]),run:async(r:NextRequest)=>(await import("@/app/api/admin/mobile-content/route")).POST(r)},
  settings:{description:"Save validated marketplace settings. Read current value first. values={settings:[{key,value,groupTitle?}]}.",schema:z.strictObject({settings:z.array(z.strictObject({key:z.string().min(1).max(160).refine(v=>!/(secret|password|token|api.?key)/i.test(v)),value:z.string().max(100000),groupTitle:z.string().max(100).optional()})).min(1).max(20)}),run:async(r:NextRequest)=>(await import("@/app/api/admin/settings/route")).POST(r)},
  manual_job:{description:"Post a job on behalf of a customer, with quote emails handled by AnyJob Select. values={recipientEmail,title,description,category,subcategory,city,country_code:IE,address?,postal_code?,budget_range_min?,budget_range_max?}. Ask for missing information, never invent customer email or location.",schema:z.strictObject({recipientEmail:z.string().email(),title:z.string().trim().min(3).max(200),description:z.string().trim().min(10).max(10000),category:z.string().min(1),subcategory:z.string().min(1),city:z.string().min(1),country_code:z.literal("IE"),address:z.string().optional(),postal_code:z.string().optional(),budget_range_min:z.number().nonnegative().optional(),budget_range_max:z.number().positive().optional()}),run:async(r:NextRequest)=>(await import("@/app/api/admin/manual-jobs/route")).POST(r)},
} as const;
export const adminActionCatalogue = Object.entries(registry).map(([name,action])=>`${name}: ${action.description}`).join("\n");
export function validateAdminAction(name:string, values:unknown) {
  if (!Object.hasOwn(registry,name)) throw new AssistantActionError("That admin workflow is not available.");
  const parsed=registry[name as keyof typeof registry].schema.safeParse(values);
  if (!parsed.success) throw new AssistantActionError(questionValidationMessage(parsed.error));
  return parsed.data as Record<string,unknown>;
}
export async function runAdminAction(name:string,values:unknown) {
  const parsed=validateAdminAction(name,values);
  const response=await registry[name as keyof typeof registry].run(new NextRequest("http://internal.invalid/admin-action",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(parsed)}));
  const body=await response.json();
  if(!response.ok) throw new AssistantActionError(safeErrorText(String(body.error || "The admin workflow rejected this change.")),response.status,"WORKFLOW_REJECTED");
  return {message:body.message || "Admin workflow completed.", rows:[], count:1};
}
export function validateQuestion(input:unknown, catalogue?: Parameters<typeof createQuestionSchema>[0]) {
  const parsed=createQuestionSchema(catalogue).safeParse(input);
  if (!parsed.success) throw new AssistantActionError(questionValidationMessage(parsed.error));
  return parsed.data;
}
export function safeErrorText(value:string) {
  return value.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g,"[redacted]")
    .replace(/Bearer\s+\S+/gi,"Bearer [redacted]")
    .replace(/(?:sk[-_](?:live|test)[-_]|gsk_|hf_|sb_secret_|eyJ)[A-Za-z0-9_.-]+/g,"[redacted]")
    .replace(/((?:password|secret|token|api[_-]?key)["']?\s*[=:]\s*["']?)[^\s,;"']+/gi,"$1[redacted]").slice(0,500);
}
export function assistantError(error:unknown) {
  if(error instanceof AssistantActionError) return {status:error.status,code:error.code,error:safeErrorText(error.message)};
  const e=error as {code?:string;message?:string;name?:string};
  const code=e?.code;
  const known:Record<string,[number,string]>={"23505":[409,"A record with that unique value already exists."],"23503":[400,"The referenced record does not exist or is still in use."],"23514":[400,"The change violates an allowed value or status rule."],"23502":[400,"A required field is missing."],"42501":[403,"The current account does not have permission for this action."],"P0002":[404,"The selected question no longer exists."],"22023":[400,"The requested position is outside this category's question list."]};
  if(code && known[code]) return {status:known[code][0],code,error:known[code][1]};
  if(e?.name==='TimeoutError'||e?.name==='AbortError')return {status:504,code:"TIMEOUT",error:"The assistant's upstream request timed out. Please retry."};
  const model=e?.message?.match(/(groq|huggingface) model request failed \((\d+)\)/i);
  if(model)return {status:502,code:`MODEL_HTTP_${model[2]}`,error:`${model[1]} returned HTTP ${model[2]}. ${model[2]==='429'?'The model rate limit or quota was reached.':model[2]==='401'?'The configured model credential was rejected.':model[2]==='402'?'The model provider requires billing or credits.':'The model service could not process this request.'}`};
  if(/Missing GROQ_API_KEY/.test(e?.message||"")) return {status:503,code:"MODEL_NOT_CONFIGURED",error:"The assistant model credential is not configured on this environment. Read-only shortcuts remain available."};
  if(/JSON|json action|empty response/.test(e?.message||""))return {status:502,code:"MODEL_INVALID_RESPONSE",error:"The model returned an invalid action. No change was applied; please retry."};
  return {status:500,code:"INTERNAL_ERROR",error:"The operation failed unexpectedly. Use this error reference to locate the server log."};
}
