import { z } from 'zod';
const reason = z.string().trim().min(3, 'Please explain the change (at least 3 characters).').max(1000);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM for the time.');
export const jobManagementAction = z.discriminatedUnion('action', [
 z.object({action:z.literal('price'),requestId:z.uuid(),reason,amount:z.number().positive().max(100000).refine(n=>Math.abs(n*100-Math.round(n*100))<1e-6,'Use at most two decimal places.')}),
 z.object({action:z.literal('reschedule'),requestId:z.uuid(),reason,date:z.iso.date(),start:clock,end:clock}).refine(v=>v.end>v.start,{message:'End time must be after start time.',path:['end']}),
 z.object({action:z.literal('cancel'),requestId:z.uuid(),reason}),
 z.object({action:z.enum(['accept','decline','withdraw']),requestId:z.uuid()}),
 z.object({action:z.literal('alerts'),enabled:z.boolean()}),
]);
export const jobManagementErrors:Record<string,[number,string]> = {
 JOB_NOT_FOUND:[404,'Job not found.'], JOB_CHANGE_NOT_FOUND:[404,'Change request not found.'],
 JOB_FORBIDDEN:[403,'Only the customer and assigned provider can manage this job.'],
 JOB_SELF_APPROVAL:[403,'The other party must respond to this request. Only its author can withdraw it.'],
 JOB_NOT_ASSIGNED:[409,'Accept a provider before requesting a job change.'],
 JOB_CLOSED:[409,'This job is closed. Its agreed terms cannot be changed.'],
 JOB_CHANGE_PENDING:[409,'A change is already awaiting a response. Resolve or withdraw it first.'],
 JOB_CHANGE_ALREADY_RESOLVED:[409,'This request has already been resolved. Refresh the job.'],
 JOB_TERMS_CHANGED:[409,'The agreed job details have changed. Withdraw this request and submit a new one.'],
 JOB_REQUEST_REUSED:[409,'This request was already submitted with different details. Refresh and try again.'],
 JOB_ALREADY_STARTED:[409,'A job that has started cannot be rescheduled.'],
 JOB_INVALID_SCHEDULE:[400,'Choose a valid future date and an end time after the start time.'],
 JOB_INVALID_PRICE:[400,'Enter a price between €0.01 and €100,000 with at most two decimal places.'],
 JOB_REASON_REQUIRED:[400,'Explain the change using 3–1,000 characters.'], JOB_UNCHANGED:[400,'These details already match the agreed job.'],
};

// Copy only reusable, customer-owned content. No identifiers, payments, contacts,
// private messages, photos, answers or stale schedule/location verification tokens.
export function reusableJobDraft(j:Record<string,any>) {
 const description=String(j.job_description||'').trim(); const blocks=description.split(/\n\s*\n/);
 if (blocks.at(-1)?.startsWith('Selected services: ')) blocks.pop();
 const titled=blocks.length>1&&blocks[0].length<=120;
 return {category_slug:j.category_slug,subcategory_slug:j.subcategory_slug||'',subcategory_slugs:Array.isArray(j.subcategory_slugs)&&j.subcategory_slugs.length?j.subcategory_slugs:(j.subcategory_slug?[j.subcategory_slug]:[]),
  job_title:titled?blocks[0].replace(/^Title:\s*/i,''):description.split('\n')[0].slice(0,90),
  job_description:titled?blocks.slice(1).join('\n\n'):description,
  service_type:j.service_type||'one_time',fulfillment_mode:j.fulfillment_mode||'in_person',
  estimated_duration_hours:j.estimated_duration_hours||2,number_of_people_needed:j.number_of_people_needed||1,
  materials_provided:Boolean(j.materials_provided),equipment_needed:j.equipment_needed||'',
  custom_tags:Array.isArray(j.custom_tags)?j.custom_tags:[],
  budget_range:Number(j.budget_range_min)>=500?'500+':Number(j.budget_range_max)>200?'200-500':Number(j.budget_range_max)>100?'100-200':Number(j.budget_range_max)>50?'50-100':'0-50'};
}
