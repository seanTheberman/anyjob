import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Field } from "@/components/ui";
import { api } from "@/lib/api";
import { normalizeFloorQuestion, validateAnswers, type ServiceQuestion } from "@/lib/service-questions";
import { useServiceCatalogue } from "@/hooks/use-service-catalogue";
import { serviceQuestionQuery } from "@/lib/service-selection";
import { allowsOnline } from "@/lib/service-catalogue-model";
export function ServiceFollowUp({category,subcategory,subcategories,mode,answers,onMode,onAnswers,onValidity}: {category:string;subcategory:string;subcategories?:string[];mode:string;answers:Record<string,string|boolean>;onMode:(mode:string)=>void;onAnswers:(answers:Record<string,string|boolean>)=>void;onValidity:(valid:boolean)=>void}) {
 const catalogue = useServiceCatalogue();
 const services = subcategories ?? [subcategory];
 const query = serviceQuestionQuery(category, services);
 const onlineAllowed = services.length > 0 && services.every(service => allowsOnline(catalogue,category,service));
 useEffect(()=>{if(!onlineAllowed && mode !== "in_person")onMode("in_person");},[onlineAllowed,mode,onMode]);
 const [questions,setQuestions]=useState<ServiceQuestion[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError('');api<{questions:ServiceQuestion[]}>(`/api/questions?${query}`).then(j=>{if(active)setQuestions(j.questions.map(normalizeFloorQuestion));}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[query,retry]);
 const valid=!loading&&!error&&['online','in_person'].includes(mode)&&!validateAnswers(questions,answers).error;
 useEffect(()=>onValidity(!!valid),[valid,onValidity]);
 const choice=(value:string,title:string,selected:boolean,press:()=>void)=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected}} onPress={press} style={{padding:14,borderWidth:2,borderColor:selected?'#dc2626':'#d1d5db',borderRadius:10}}><Text>{title}</Text></Pressable>;
 return <View style={{gap:14}}><Text>{onlineAllowed ? "Where should the work happen?" : "A few more details"}</Text>{onlineAllowed ? <>{choice('online','Online — no in-person visit',mode==='online',()=>onMode('online'))}{choice('in_person','At a location — provider visits',mode==='in_person',()=>onMode('in_person'))}</> : <Text>This service takes place at the job location.</Text>}
 {loading?<Text>Loading service questions…</Text>:null}{error?<Pressable onPress={()=>setRetry(x=>x+1)}><Text>{error} Tap to retry.</Text></Pressable>:null}
 {questions.map(q=><View key={q.id} style={{gap:8}}>{['select','toggle'].includes(q.field_type)?<><Text>{services.length > 1 && q.subcategory_slug ? `${catalogue.subcategories[category]?.find(s=>s.slug===q.subcategory_slug)?.name || q.subcategory_slug} — ${q.label}` : q.label}{q.required?' *':''}{['text','textarea'].includes(q.field_type)?' (shared after acceptance)':''}</Text>{(q.field_type==='toggle'?['Yes','No']:q.options||[]).map(option=>{const answer=q.field_type==='toggle'?option==='Yes':option;return choice(option,option,answers[q.id]===answer,()=>onAnswers({...answers,[q.id]:answer}));})}</>:<Field label={(services.length > 1 && q.subcategory_slug ? `${catalogue.subcategories[category]?.find(s=>s.slug===q.subcategory_slug)?.name || q.subcategory_slug} — ${q.label}` : q.label)+(q.required?' *':'')} multiline={q.field_type==='textarea'} keyboardType={q.field_type==='number'?'numeric':'default'} value={String(answers[q.id]??'')} maxLength={2000} placeholder={q.placeholder||''} onChangeText={text=>onAnswers({...answers,[q.id]:text})}/>}</View>)}</View>;
}
