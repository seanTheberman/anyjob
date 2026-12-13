"use client";
import { useEffect, useState } from "react";
import { CATEGORIES, SUBCATEGORIES } from "@/lib/questionnaire/catalogue";
import type { ServiceQuestion } from "@/lib/questionnaire/questions";
const empty = {category_slug:"menage",subcategory_slug:null,question_key:"",label:"",field_type:"text",placeholder:"",options:[],required:false,display_order:1,is_active:true} as Omit<ServiceQuestion,"id">;
export default function ServiceQuestionsAdmin() {
  const [questions,setQuestions]=useState<ServiceQuestion[]>([]), [draft,setDraft]=useState<Partial<ServiceQuestion>>(empty), [message,setMessage]=useState(""), [busy,setBusy]=useState(false);
  async function load(){const r=await fetch('/api/admin/service-questions');const j=await r.json();if(!r.ok)throw Error(j.error);setQuestions(j.questions);}
  useEffect(()=>{void load().catch(e=>setMessage(e.message));},[]);
  function field(key:keyof ServiceQuestion,value:unknown){setDraft(p=>({...p,[key]:value}));}
  async function save(){setBusy(true);setMessage("");try{const r=await fetch('/api/admin/service-questions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...draft,options:draft.field_type==='select'?(draft.options||[]).map(x=>x.trim()).filter(Boolean):null})});const j=await r.json();if(!r.ok)throw Error(j.error);await load();setDraft(empty);setMessage('Saved. Web and app use this question for new requests.');}catch(e){setMessage(e instanceof Error?e.message:'Save failed.');}finally{setBusy(false);}}
  return <main className="space-y-5 p-6"><h1 className="text-2xl font-bold">Service follow-up questions</h1><p>Edit the questions shown after a customer chooses a service. Existing job answers keep their original question text.</p>{message?<p role="status">{message}</p>:null}
  <form className="grid gap-4 rounded-lg border bg-white p-5 md:grid-cols-2" onSubmit={e=>{e.preventDefault();void save();}}>
    <label>Category<select className="block w-full rounded border p-2" value={draft.category_slug} onChange={e=>setDraft(p=>({...p,category_slug:e.target.value,subcategory_slug:null}))}>{[...CATEGORIES,{slug:"custom",name:"Custom job"}].map(c=><option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label>
    <label>Service<select className="block w-full rounded border p-2" value={draft.subcategory_slug||""} onChange={e=>field("subcategory_slug",e.target.value||null)}><option value="">All services in this category</option>{(SUBCATEGORIES[draft.category_slug||""]||[]).map(s=><option key={s.slug} value={s.slug}>{s.name}</option>)}<option value={draft.category_slug==="custom"?"custom-job":`other-${draft.category_slug}`}>Other</option></select></label>
    {([['question_key','Question key'],['label','Question'],['placeholder','Hint']] as const).map(([key,label])=><label key={key}>{label}<input className="block w-full rounded border p-2" value={String(draft[key]||'')} onChange={e=>field(key,e.target.value)} required={['category_slug','question_key','label'].includes(key)}/></label>)}
    <label>Answer type<select className="block w-full rounded border p-2" value={draft.field_type} onChange={e=>field('field_type',e.target.value)}>{['text','textarea','number','select','toggle'].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Options (one per line)<textarea className="block w-full rounded border p-2" value={(draft.options||[]).join('\n')} onChange={e=>field('options',e.target.value.split('\n'))}/></label>
    <label>Display order<input className="block w-full rounded border p-2" type="number" min={0} max={999} value={draft.display_order} onChange={e=>field('display_order',Number(e.target.value))}/></label>
    {(['required','is_active'] as const).map(key=><label key={key}><input type="checkbox" checked={!!draft[key]} onChange={e=>field(key,e.target.checked)}/> {key==='required'?'Answer required':'Active'}</label>)}
    <button disabled={busy} className="rounded bg-red-600 p-3 text-white">{busy?'Saving…':'Save question'}</button><button type="button" onClick={()=>setDraft(empty)}>New question</button>
  </form><div className="space-y-2">{questions.map(q=><button key={q.id} onClick={()=>setDraft(q)} className="block w-full rounded border bg-white p-4 text-left"><strong>{q.label}</strong><span className="block text-sm">{q.category_slug} / {q.subcategory_slug||'All services'} · {q.field_type} · {q.is_active?'Active':'Hidden'}</span></button>)}</div></main>;
}
