"use client";

import { useEffect, useRef, useState } from "react";
import { CATEGORIES, SUBCATEGORIES } from "@/lib/questionnaire/catalogue";
import type { ServiceQuestion } from "@/lib/questionnaire/questions";


type Draft = Omit<ServiceQuestion, "id"> & { id?: string };
const fieldClass = "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-3 text-sm";
const answerTypes = { text: "Short text", textarea: "Long text", number: "Number", select: "Dropdown", toggle: "Yes / No" };

export default function ServiceQuestionsAdmin() {
  const [questions, setQuestions] = useState<ServiceQuestion[]>([]);
  const [catalogue, setCatalogue] = useState({categories:CATEGORIES,subcategories:SUBCATEGORIES});
  const categories = [...catalogue.categories, {slug:"custom",name:"Custom job"}];
  const subcategories = catalogue.subcategories;
  useEffect(() => { const value = new URLSearchParams(window.location.search).get("category"); if(value) setCategory(value); }, []);
  const [serviceFilter, setServiceFilter] = useState("");
  const [category, setCategory] = useState("menage");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const editorRef = useRef<HTMLElement>(null);
  const categoryName = categories.find(item => item.slug === category)?.name || category;
  const visibleQuestions = questions.filter(question => question.category_slug === category && (!serviceFilter || ((!question.subcategory_slug || question.subcategory_slug === serviceFilter) && !question.excluded_subcategory_slugs?.includes(serviceFilter))))
    .sort((a, b) => a.display_order - b.display_order || a.label.localeCompare(b.label));

  useEffect(() => {
    let active = true;
    const refresh = () => fetch("/api/admin/service-questions").then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load questions.");
      if (active) { setQuestions(body.questions); if(body.catalogue) setCatalogue(body.catalogue); }
    }).catch(error => { if (active) setMessage(error.message); })
      .finally(() => { if (active) setLoading(false); });
    void refresh();
    const assistantRefresh = () => { setMessage("Questions updated by the assistant. Select a question to load its latest version."); void refresh(); };
    window.addEventListener("anyjob:admin-data-changed", assistantRefresh);
    return () => { active = false; window.removeEventListener("anyjob:admin-data-changed", assistantRefresh); };
  }, []);

  function showEditor(next: Draft) {
    setDraft(next);
    setMessage("");
    // Keep the list visible on desktop; bring the form into view on smaller screens.
    if (window.innerWidth < 1280) requestAnimationFrame(() => editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function changeCategory(value: string) {
    setCategory(value);
    setServiceFilter("");
    setDraft(null);
    setMessage("");
  }

  function newQuestion() {
    showEditor({ category_slug: category, subcategory_slug: serviceFilter || null,
      question_key: `question_${Date.now().toString(36)}`, label: "", field_type: "text",
      placeholder: "", options: [], required: false, display_order: visibleQuestions.length
        ? Math.min(999, Math.max(...visibleQuestions.map(question => question.display_order)) + 1) : 1,
      is_active: true,
    });
  }

  function field<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft(current => current ? { ...current, [key]: value } : null);
    setMessage("");
  }

  async function save() {
    if (!draft || draft.category_slug !== category) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/service-questions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, options: draft.field_type === "select"
          ? (draft.options || []).map(option => option.trim()).filter(Boolean) : null }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save question.");
      const saved = body.question as ServiceQuestion;
      setQuestions(current => [...current.filter(question => question.id !== saved.id), saved]);
      setDraft(saved);
      setMessage("Saved. This question is updated for new requests on web and app.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Save failed. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="space-y-6 p-6 pb-32">
    <div><h1 className="text-2xl font-bold">Service follow-up questions</h1>
      <p className="mt-2 text-sm text-slate-600">Choose a category, then select a question to edit. Existing job answers keep their original question text.</p></div>
    <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border bg-white p-4">
      <label className="min-w-64 text-sm font-semibold">Category
        <select className={fieldClass} value={category} disabled={busy} onChange={event => changeCategory(event.target.value)}>
          {categories.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
        </select>
      </label>
      <label className="min-w-64 text-sm font-semibold">Service filter
        <select className={fieldClass} value={serviceFilter} disabled={busy} onChange={e => { setServiceFilter(e.target.value); setDraft(null); }}>
          <option value="">All services in this category</option>{(subcategories[category] || []).map(s => <option key={s.slug} value={s.slug}>{s.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy || loading} onClick={newQuestion} className="rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">Add question to {categoryName}</button>
    </div>
    {message && <p role="status" className="rounded-lg border bg-white p-3 text-sm">{message}</p>}
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <section aria-label={`${categoryName} questions`} className="space-y-3">
        <h2 className="font-semibold">{categoryName} questions {!loading && <span className="text-slate-500">({visibleQuestions.length})</span>}</h2>
        {loading && <p>Loading questions…</p>}
        {!loading && !visibleQuestions.length && <p className="rounded-lg border bg-white p-5 text-sm text-slate-600">No questions in this category yet. Add one above.</p>}
        {visibleQuestions.map(question => {
          const selected = draft?.id === question.id;
          const serviceName = subcategories[category]?.find(service => service.slug === question.subcategory_slug)?.name || (question.subcategory_slug ? "Other" : "All services");
          return <button type="button" key={question.id} disabled={busy} onClick={() => showEditor(question)}
            aria-pressed={selected} aria-label={`Edit ${question.label}`}
            className={`flex w-full items-center justify-between gap-4 rounded-xl border-2 p-4 text-left transition-colors ${selected ? "border-red-600 bg-red-50 ring-1 ring-red-600" : "border-slate-200 bg-white hover:border-red-300"}`}>
            <span><strong className="block text-sm">{question.label}</strong><span className="mt-1 block text-xs text-slate-600">{serviceName} · {answerTypes[question.field_type]} · {question.is_active ? "Active" : "Hidden"}</span></span>
            <span className={`shrink-0 rounded-md px-3 py-1 text-xs font-bold ${selected ? "bg-red-600 text-white" : "bg-slate-100 text-slate-700"}`}>{selected ? "Editing" : "Edit"}</span>
          </button>;
        })}
      </section>
      <section ref={editorRef} aria-label="Question editor" className="scroll-mt-24 rounded-xl border bg-white p-5 xl:sticky xl:top-24">
        {!draft ? <div className="py-12 text-center"><h2 className="font-semibold">Select a {categoryName} question</h2><p className="mt-2 text-sm text-slate-600">Click Edit beside a question to change its text, answer options and settings.</p></div> :
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
            <div><p className="text-xs font-semibold uppercase tracking-wide text-red-600">{categoryName}</p><h2 className="mt-1 text-lg font-semibold">{draft.id ? "Edit question" : "New question"}</h2></div>
            <fieldset disabled={busy} className="space-y-4">
              <label className="block text-sm font-semibold">Question<input className={fieldClass} value={draft.label} maxLength={250} required onChange={event => field("label", event.target.value)} /></label>
              <label className="block text-sm font-semibold">Applies to<select className={fieldClass} value={draft.subcategory_slug || ""} onChange={event => field("subcategory_slug", event.target.value || null)}>
                <option value="">All {categoryName} services</option>{(subcategories[category] || []).map(service => <option key={service.slug} value={service.slug}>{service.name}</option>)}<option value={category === "custom" ? "custom-job" : `other-${category}`}>Other</option>
              </select></label>
              {!draft.subcategory_slug && <details className="rounded-lg border p-3 text-sm"><summary>Excluded services ({draft.excluded_subcategory_slugs?.length || 0})</summary><p className="my-2 text-slate-600">This category question will not appear for checked services.</p><div className="grid max-h-48 gap-2 overflow-auto">{(subcategories[category] || []).map(service => <label key={service.slug}><input type="checkbox" checked={draft.excluded_subcategory_slugs?.includes(service.slug) || false} onChange={event => field("excluded_subcategory_slugs", event.target.checked ? [...(draft.excluded_subcategory_slugs || []),service.slug] : (draft.excluded_subcategory_slugs || []).filter(slug => slug !== service.slug))} /> {service.name}</label>)}</div></details>}
              <label className="block text-sm font-semibold">Answer type<select className={fieldClass} value={draft.field_type} onChange={event => field("field_type", event.target.value as ServiceQuestion["field_type"])}>{Object.entries(answerTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              {draft.field_type === "select" && <label className="block text-sm font-semibold">Answer options (one per line)<textarea className={fieldClass} rows={5} required value={(draft.options || []).join("\n")} onChange={event => field("options", event.target.value.split("\n"))} /></label>}
              {["text", "textarea", "number"].includes(draft.field_type) && <label className="block text-sm font-semibold">Hint (optional)<input className={fieldClass} value={draft.placeholder || ""} maxLength={250} onChange={event => field("placeholder", event.target.value)} /></label>}
              <label className="block text-sm font-semibold">Display order<input className={fieldClass} type="number" min={0} max={999} required value={draft.display_order} onChange={event => field("display_order", Number(event.target.value))} /></label>
              <div className="flex flex-wrap gap-5 text-sm"><label><input type="checkbox" checked={draft.required} onChange={event => field("required", event.target.checked)} /> Answer required</label><label><input type="checkbox" checked={draft.is_active} onChange={event => field("is_active", event.target.checked)} /> Active</label></div>
              <button className="w-full rounded-lg bg-red-600 p-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : draft.id ? "Save changes" : "Add question"}</button>
            </fieldset>
          </form>}
      </section>
    </div>
  </main>;
}
