import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Field } from "@/components/ui";
import { api } from "@/lib/api";
import { supportsOnlineWork, validateAnswers, type ServiceQuestion } from "@/lib/service-questions";
export function ServiceFollowUp({category,subcategory,mode,answers,onMode,onAnswers,onValidity}: {category:string;subcategory:string;mode:string;answers:Record<string,string|boolean>;onMode:(mode:string)=>void;onAnswers:(answers:Record<string,string|boolean>)=>void;onValidity:(valid:boolean)=>void}) {
 const onlineAllowed = supportsOnlineWork(category,subcategory);
 useEffect(()=>{if(!onlineAllowed && mode !== "in_person")onMode("in_person");},[onlineAllowed,mode,onMode]);
 const [questions,setQuestions]=useState<ServiceQuestion[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError('');api<{questions:ServiceQuestion[]}>(`/api/questions?${new URLSearchParams({category_slug:category,subcategory_slug:subcategory})}`).then(j=>{if(active)setQuestions(j.questions);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[category,subcategory,retry]);
 const valid=!loading&&!error&&['online','in_person'].includes(mode)&&!validateAnswers(questions,answers).error;
 useEffect(()=>onValidity(!!valid),[valid,onValidity]);
 const choice=(value:string,title:string,selected:boolean,press:()=>void)=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected}} onPress={press} style={{padding:14,borderWidth:2,borderColor:selected?'#dc2626':'#d1d5db',borderRadius:10}}><Text>{title}</Text></Pressable>;
 return <View style={{gap:14}}><Text>{onlineAllowed ? "Where should the work happen?" : "A few more details"}</Text>{onlineAllowed ? <>{choice('online','Online — no in-person visit',mode==='online',()=>onMode('online'))}{choice('in_person','At a location — provider visits',mode==='in_person',()=>onMode('in_person'))}</> : <Text>This service takes place at the job location.</Text>}
 {loading?<Text>Loading service questions…</Text>:null}{error?<Pressable onPress={()=>setRetry(x=>x+1)}><Text>{error} Tap to retry.</Text></Pressable>:null}
 {questions.map(q=><View key={q.id} style={{gap:8}}>{['select','toggle'].includes(q.field_type)?<><Text>{q.label}{q.required?' *':''}{['text','textarea'].includes(q.field_type)?' (shared after acceptance)':''}</Text>{(q.field_type==='toggle'?['Yes','No']:q.options||[]).map(option=>{const answer=q.field_type==='toggle'?option==='Yes':option;return choice(option,option,answers[q.id]===answer,()=>onAnswers({...answers,[q.id]:answer}));})}</>:<Field label={q.label+(q.required?' *':'')} multiline={q.field_type==='textarea'} keyboardType={q.field_type==='number'?'numeric':'default'} value={String(answers[q.id]||'')} maxLength={2000} placeholder={q.placeholder||''} onChangeText={text=>onAnswers({...answers,[q.id]:text})}/>}</View>)}</View>;
}
