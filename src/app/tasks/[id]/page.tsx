'use client';
import { useEffect,useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
export default function PublicTaskDetail(){
 const {id}=useParams<{id:string}>();const [job,setJob]=useState<any>(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;fetch(`/api/jobs/${encodeURIComponent(id)}`,{cache:'no-store'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'Job unavailable');return d.job;}).then(j=>{if(live)setJob(j);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[id]);
 return <main className="mx-auto max-w-2xl space-y-5 px-5 py-10"><Link href="/tasks" className="text-red-600 underline">Browse tasks</Link>{error?<p role="alert">{error}</p>:!job?<p>Loading job…</p>:<><h1 className="text-3xl font-bold">{job.title}</h1><p className="capitalize">{job.status.replaceAll('_',' ')} · {job.location.city}</p><p>{job.date} · {job.startTime}–{job.endTime}</p><p className="whitespace-pre-wrap">{job.description}</p><p>Budget: €{job.budget.min}–€{job.budget.max||'Open'}</p>{['approved','submitted','open','live'].includes(job.status)?<Link className="inline-block rounded-xl bg-red-600 px-5 py-3 font-semibold text-white" href={`/pro/jobs/${id}`}>Open provider view to quote</Link>:<p>This job is no longer accepting quotes.</p>}</>}</main>;
}
