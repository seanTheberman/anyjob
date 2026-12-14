'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Bell, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronRight, Clock3, Copy, CreditCard, History, Loader2, SlidersHorizontal, Wallet, X, XCircle } from 'lucide-react';
import styles from './JobManagement.module.css';
type Change={id:string;kind:string;status:string;reason:string;requested_by:string;created_at:string;before_values:Record<string,any>;proposed_values:Record<string,any>};
type State={userId:string;alertsEnabled:boolean;changes:Change[];job:{id:string;title:string;status:string;date:string;start:string;end:string;amount:number|null;originalAmount:number|null;isCustomer:boolean;assigned:boolean;canChange:boolean;city:string;online:boolean}};
const money=(n:unknown)=>`€${Number(n).toFixed(2)}`;
function terms(c:Change){return c.kind==='price'?`${money(c.before_values.amount)} → ${money(c.proposed_values.amount)}`:c.kind==='reschedule'?`${c.before_values.date||'Flexible'} ${c.before_values.start||''} → ${c.proposed_values.date} ${c.proposed_values.start}–${c.proposed_values.end}`:'Cancel the agreed job';}
export function JobManagement({jobId,onChanged}:{jobId:string;onChanged?:()=>void}) {
 const dialog=useRef<HTMLDialogElement>(null); const [open,setOpen]=useState(false);const [data,setData]=useState<State|null>(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [kind,setKind]=useState(''),[reason,setReason]=useState(''),[amount,setAmount]=useState(''),[date,setDate]=useState(''),[start,setStart]=useState('09:00'),[end,setEnd]=useState('17:00');
 const formRef=useRef<HTMLFormElement>(null);
 useEffect(()=>{if(kind)formRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'});},[kind]);
 const attempt=useRef<{key:string;id:string}|null>(null);
 const load=useCallback(async()=>{const res=await fetch(`/api/jobs/${jobId}/manage`,{cache:'no-store'});const json=await res.json();if(!res.ok)throw Error(json.error||'Could not load job.');setData(json);},[jobId]);
 useEffect(()=>{if(!open)return;let live=true;const refresh=()=>load().catch(e=>{if(live)setError(e.message);});void refresh();const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);return()=>{live=false;clearInterval(timer);window.removeEventListener('focus',refresh);};},[open,load]);
 async function send(payload:Record<string,unknown>){if(busy)return;setBusy(true);setError('');setNotice('');try{const res=await fetch(`/api/jobs/${jobId}/manage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)});const json=await res.json();if(!res.ok)throw Error(json.error||'Could not update job.');setKind('');setReason('');attempt.current=null;await load();onChanged?.();setNotice(payload.action==='alerts'?'Alert settings saved.':'Change saved. We’ll notify both parties.');}catch(e){setError(e instanceof Error?e.message:'Connection lost. Refresh to check whether the request was saved before retrying.');}finally{setBusy(false);}}
 function propose(e:React.FormEvent){e.preventDefault();const values={action:kind,reason,...(kind==='price'?{amount:Number(amount)}:kind==='reschedule'?{date,start,end}:{})};const key=JSON.stringify(values);if(attempt.current?.key!==key)attempt.current={key,id:crypto.randomUUID()};void send({...values,requestId:attempt.current.id});}
 function choose(next:string){setKind(next);setReason('');setAmount(String(data?.job.amount||''));setDate(data?.job.date||'');setStart(data?.job.start||'09:00');setEnd(data?.job.end||'17:00');setError('');setNotice('');}
 const pending=data?.changes.find(c=>c.status==='pending');
 const button=styles.button;
 const primary=styles.primary;
 const job=data?.job;
 const formattedDate=job?.date?new Date(job.date+'T12:00:00').toLocaleDateString('en-IE',{weekday:'short',day:'numeric',month:'short'}):'Flexible date';
 const actionClass=(value:string)=>`${styles.action} ${kind===value?styles.selected:''}`;
 return <>
  <button type="button" className={styles.trigger} onClick={()=>{setOpen(true);dialog.current?.showModal();}}><SlidersHorizontal size={16}/>Manage job</button>
  <dialog ref={dialog} aria-label="Manage job" onClose={()=>setOpen(false)} className={styles.dialog}>
   <header className={styles.header}><div><span className={styles.eyebrow}>YOUR BOOKING</span><h2>Manage job</h2></div><button type="button" aria-label="Close" className={styles.close} onClick={()=>dialog.current?.close()}><X size={20}/></button></header>
   <div className={styles.body}>
    {error&&<div role="alert" className={styles.error}><XCircle size={17}/><div>{error} <button onClick={()=>void load().then(()=>setError('')).catch(e=>setError(e.message))}>Refresh</button></div></div>}
    {notice&&<div role="status" className={styles.success}><CheckCircle2 size={17}/><span>{notice}</span></div>}
    {!data||!job?<div className={styles.loading}><Loader2 size={20} className="animate-spin"/>Loading your job…</div>:<>
     <section className={styles.summary}>
      <div className={styles.titleRow}><h3>{job.title}</h3><span className={`${styles.badge} ${job.status==='cancelled'?styles.cancelledBadge:''}`}><span/>{job.status.replaceAll('_',' ')}</span></div>
      <div className={styles.facts}>
       <div className={styles.fact}><CalendarDays size={18}/><div><span>Scheduled for</span><strong>{formattedDate}</strong><small>{job.start&&job.end?`${job.start} – ${job.end}`:'Time to be agreed'}</small></div></div>
       {job.assigned&&<div className={styles.fact}><Wallet size={18}/><div><span>Agreed provider price</span><strong data-testid="agreed-job-price" className={styles.price}>{money(job.amount)}</strong><small>Paid directly to the provider</small></div></div>}
      </div>
     </section>
     {pending&&<section className={styles.pending}><div className={styles.pendingHeading}><Clock3 size={18}/><h3>Awaiting {pending.requested_by===data.userId?'the other party’s response':'your response'}</h3></div><p className={styles.proposed}>{terms(pending)}</p><p className={styles.reason}>{pending.reason}</p><div className={styles.buttons}>{pending.requested_by===data.userId?<button className={button} disabled={busy} onClick={()=>void send({action:'withdraw',requestId:pending.id})}>Withdraw request</button>:<><button className={primary} disabled={busy} onClick={()=>void send({action:'accept',requestId:pending.id})}><Check size={16}/>Accept change</button><button className={button} disabled={busy} onClick={()=>void send({action:'decline',requestId:pending.id})}>Decline</button></>}</div></section>}
     {job.canChange&&!pending&&<section><div className={styles.sectionHeading}><h3>Make a change</h3><span>Confirmed by both parties</span></div><div className={styles.actionGrid}>
      {job.status!=='in_progress'&&<button aria-label="Reschedule" aria-pressed={kind==='reschedule'} className={actionClass('reschedule')} onClick={()=>choose('reschedule')}><span className={styles.actionIcon}><CalendarDays size={20}/></span><strong>Reschedule</strong><span>Choose a new date or time</span><ChevronRight className={styles.actionArrow} size={16}/></button>}
      <button aria-label="Change price" aria-pressed={kind==='price'} className={actionClass('price')} onClick={()=>choose('price')}><span className={styles.actionIcon}><Wallet size={20}/></span><strong>Change price</strong><span>Increase or decrease the price</span><ChevronRight className={styles.actionArrow} size={16}/></button>
     </div></section>}
     {kind&&!pending&&job.canChange&&<form ref={formRef} onSubmit={propose} className={styles.form}><div className={styles.formHeading}><h3>{kind==='cancel'?'Request cancellation':kind==='price'?'Propose a new provider price':'Propose a new schedule'}</h3><button className={styles.close} type="button" aria-label="Back" disabled={busy} onClick={()=>setKind('')}><X size={17}/></button></div><p>The other party must accept before the job changes.</p>
      {kind==='price'&&<label>New provider price (€)<input type="number" min="0.01" max="100000" step="0.01" required value={amount} onChange={e=>setAmount(e.target.value)}/><small>Your original AnyJob fee stays unchanged.</small></label>}
      {kind==='reschedule'&&<><label>Date<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label><div className={styles.timeFields}><label>Start<input type="time" required value={start} onChange={e=>setStart(e.target.value)}/></label><label>End<input type="time" required value={end} onChange={e=>setEnd(e.target.value)}/></label></div><small>Times are local to the job location.</small></>}
      {kind==='cancel'&&<p className={styles.cancelNote}>Cancellation does not automatically refund the AnyJob fee. Contact support for a fee review.</p>}
      <label>Reason<textarea rows={3} placeholder="Let the other party know why…" required minLength={3} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className={primary} disabled={busy}>{busy?<><Loader2 size={16} className="animate-spin"/>Saving…</>:<>Send request<ArrowUpRight size={16}/></>}</button>
     </form>}
     <section className={styles.tools}>
      {job.isCustomer&&<Link className={styles.toolRow} href={`/questionnaire?copyFrom=${jobId}&from_dashboard=1`} aria-label="Post a similar task"><span className={styles.toolIcon}><Copy size={18}/></span><span className={styles.toolText}><strong>Post a similar task</strong><small>Reuse the details. Start a new request.</small></span><ArrowUpRight size={17}/></Link>}
      <div className={styles.toolRow}><span className={styles.toolIcon}><Bell size={18}/></span><div className={styles.toolText}><strong>Similar-job alerts</strong><small>This service · {job.online?'Online':job.city||'Your area'}</small></div><button className={`${styles.toggle} ${data.alertsEnabled?styles.toggleOn:''}`} disabled={busy} aria-label={data.alertsEnabled?'Turn alerts off':'Set up alerts'} aria-pressed={data.alertsEnabled} onClick={()=>void send({action:'alerts',enabled:!data.alertsEnabled})}><span>{data.alertsEnabled&&<Check size={12}/>}</span></button></div>
      {job.canChange&&!pending&&<button aria-label="Cancel task" aria-pressed={kind==='cancel'} className={`${styles.toolRow} ${styles.cancelRow} ${kind==='cancel'?styles.cancelSelected:''}`} onClick={()=>choose('cancel')}><span className={styles.toolIcon}><XCircle size={18}/></span><span className={styles.toolText}><strong>Cancel task</strong><small>Request cancellation of this booking</small></span><ChevronRight size={17}/></button>}
     </section>
     <details className={styles.details}><summary><CreditCard size={16}/><span>Payments & cancellation</span><ChevronDown size={16}/></summary><p>Pay the provider directly. Price changes do not charge your card or change your original AnyJob fee receipt. Cancellation does not automatically issue a refund. <Link href={job.isCustomer?'/dashboard/account?tab=support':'/pro/help'}>Contact support</Link> for a fee review.</p><p>Similar-job alerts are sent by email and in-app. Push follows your notification preferences.</p></details>
     {!!data.changes.length&&<details className={styles.details}><summary><History size={16}/><span>Change history</span><small>{data.changes.length}</small><ChevronDown size={16}/></summary><ul className={styles.history}>{data.changes.map(c=><li key={c.id}><div><strong>{c.kind==='price'?'Price change':c.kind==='reschedule'?'Schedule change':'Cancellation'}</strong><span className={styles.historyStatus}>{c.status}</span></div><p>{terms(c)}</p><p className={styles.reason}>{c.reason}</p></li>)}</ul></details>}
    </>}
   </div>
  </dialog>
 </>;
}
