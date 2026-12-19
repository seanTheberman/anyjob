"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus, Pencil, Check, EyeOff } from "lucide-react";
import { CategoryIcon, SubcategoryIcon } from "@/components/shared/CategoryIcon";
import { SERVICE_ICON_OPTIONS } from "@/lib/mobile-content/service-categories";
import { categorySlug } from "@/lib/service-catalogue/schema";
import type { ServiceCatalogue, ServiceCategory, ServiceSubcategory } from "@/lib/service-catalogue/model";
import { refreshServiceCatalogue } from "@/hooks/useServiceCatalogue";

type Draft = { kind: "category" | "subcategory"; id?: string; updated_at?: string; name: string; slug: string; category_slug: string; color: string; icon: string; display_order: number; is_active: boolean; supports_online: boolean };
const input = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100";
export default function ServiceCategoriesPage() {
  const [catalogue, setCatalogue] = useState<ServiceCatalogue>({ categories: [], subcategories: {} });
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  async function load() {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/service-categories", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load categories.");
      setCatalogue(data); setSelected(current => current || data.categories[0]?.slug || "");
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  const parent = catalogue.categories.find(c => c.slug === selected);
  const services = catalogue.subcategories[selected] || [];
  function edit(kind: Draft["kind"], item?: ServiceCategory | ServiceSubcategory) {
    setError(""); setMessage("");
    setDraft({ kind, name: "", slug: "", category_slug: selected, color: "#DC2626", is_active: true,
      display_order: (kind === "category" ? Math.max(0, ...catalogue.categories.map(c => c.display_order)) : Math.max(0, ...services.map(s => s.display_order))) + 1,
      supports_online: kind === "subcategory" ? parent?.supports_online || false : false, ...item, icon: item?.icon ?? (kind === "category" ? "sparkles" : "") });
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!draft) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/service-categories", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, icon: draft.icon || null }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save this item.");
      if (draft.kind === "category") setSelected(data.item.slug);
      setDraft(null); setMessage(data.message); await load(); await refreshServiceCatalogue(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="mx-auto max-w-7xl space-y-6 p-4 pb-28 sm:p-6 sm:pb-28">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold text-slate-950">Service categories</h1><p className="mt-2 text-sm text-slate-600">Manage the categories and services customers can choose on web and mobile.</p></div><button disabled={loading || busy} onClick={() => edit("category")} className="flex items-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"><Plus size={18} /> Add category</button></header>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error} {!draft && <button onClick={() => { setError(""); void load(); }} className="ml-3 underline">Retry</button>}</div>}
    {message && <div role="status" className="flex gap-2 rounded-xl bg-green-50 p-4 text-sm text-green-800"><Check size={18} />{message}</div>}
    <div className="grid items-start gap-5 lg:grid-cols-[320px_1fr]">
      <section className="overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4"><label className="text-sm font-semibold">Find a category<input className={input} placeholder="Search categories…" value={search} onChange={e => setSearch(e.target.value)} /></label></div><div className="max-h-48 overflow-auto lg:max-h-[65vh] p-2">
        {loading && <p className="p-4 text-sm text-slate-500">Loading categories…</p>}
        {!loading && catalogue.categories.filter(c => c.name.toLowerCase().includes(search.toLowerCase())).map(c => <button key={c.slug} disabled={busy} aria-pressed={selected === c.slug} onClick={() => { setSelected(c.slug); setDraft(null); setMessage(""); }} className={`mb-1 flex w-full items-center gap-3 rounded-xl border p-3 text-left ${selected === c.slug ? "border-red-200 bg-red-50 text-red-800 ring-1 ring-red-200" : "border-transparent hover:bg-slate-50"}`}><span style={{ color: c.color }}><CategoryIcon slug={c.slug} iconName={c.icon} className="size-5" /></span><span className="flex-1"><strong className="block text-sm">{c.name}</strong><span className="text-xs text-slate-500">{catalogue.subcategories[c.slug]?.length || 0} subcategories{!c.is_active ? " · Hidden" : ""}</span></span>{selected === c.slug && <Check size={16} />}</button>)}
        {!loading && !catalogue.categories.length && <p className="p-4 text-sm text-slate-500">Add your first category to get started.</p>}
      </div></section>
      <section className="rounded-2xl border bg-white p-4 sm:p-6">
        {draft ? <form onSubmit={save} className="space-y-5"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-red-600">{draft.kind === "subcategory" ? parent?.name : "Service catalogue"}</p><h2 className="mt-1 text-xl font-bold">{draft.id ? "Edit" : "Add"} {draft.kind}</h2></div><button type="button" disabled={busy} onClick={() => setDraft(null)} className="rounded-lg border px-3 py-2 text-sm">Cancel</button></div>
          <label className="block text-sm font-semibold">{draft.kind === "category" ? "Category name" : "Subcategory name"}<input autoFocus required minLength={2} maxLength={100} className={input} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value, slug: draft.id ? draft.slug : categorySlug(e.target.value) })} placeholder={draft.kind === "category" ? "e.g. Photography" : "e.g. Wedding photography"} /></label>
          {!draft.id && <label className="block text-sm font-semibold">URL reference<input required className={input} value={draft.slug} onChange={e => setDraft({ ...draft, slug: e.target.value })} /><span className="mt-1 block text-xs font-normal text-slate-500">Created from the name. This stays fixed after saving to keep existing links working.</span></label>}
          <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-semibold">Display order<input className={input} type="number" required min={0} max={9999} value={draft.display_order} onChange={e => setDraft({ ...draft, display_order: Number(e.target.value) })} /></label>{draft.kind === "category" && <><label className="text-sm font-semibold">Colour<input aria-label="Category colour" className={`${input} h-11`} type="color" value={draft.color} onChange={e => setDraft({ ...draft, color: e.target.value })} /></label></>}</div>
          <fieldset>
            <legend className="text-sm font-semibold">Icon</legend>
            <div className="mt-2 grid max-h-64 grid-cols-4 gap-2 overflow-y-auto rounded-xl border p-2 sm:grid-cols-6">
              {[...(draft.kind === "subcategory" ? [{ value: "", label: "Automatic" }] : []), ...SERVICE_ICON_OPTIONS].map(option => (
                <button key={option.value} type="button" aria-label={option.label} aria-pressed={draft.icon === option.value}
                  onClick={() => setDraft({ ...draft, icon: option.value })}
                  className="flex flex-col items-center justify-center gap-1 rounded-lg border border-transparent px-1 py-2 text-center text-xs hover:bg-slate-50 aria-pressed:border-red-500 aria-pressed:bg-red-50 aria-pressed:text-red-800">
                  {option.value ? <CategoryIcon slug={draft.slug} iconName={option.value} className="size-5" /> :
                    <SubcategoryIcon slug={draft.slug} categorySlug={parent?.slug} parentIcon={parent?.icon} className="size-5" />}
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex items-start gap-3 rounded-xl border p-4 text-sm"><input className="mt-1" type="checkbox" checked={draft.is_active} onChange={e => setDraft({ ...draft, is_active: e.target.checked })} /><span><strong>Visible to customers</strong><span className="mt-1 block text-slate-500">Hidden items stay on existing jobs but cannot be selected for new requests. Hiding a category also hides its subcategories.</span></span></label>
          <label className="flex items-start gap-3 rounded-xl border p-4 text-sm"><input className="mt-1" type="checkbox" checked={draft.supports_online} onChange={e => setDraft({ ...draft, supports_online: e.target.checked })} /><span><strong>Can be done online</strong><span className="mt-1 block text-slate-500">{draft.kind === "category" ? "Default for new subcategories and Other requests. Existing subcategories keep their own setting." : "Customers can choose online or at a location. Leave off for work that requires a physical visit."}</span></span></label>
          <button disabled={busy} className="w-full rounded-xl bg-red-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : `Save ${draft.kind}`}</button>
        </form> : parent ? <><div className="flex flex-wrap items-center justify-between gap-3 border-b pb-5"><div><h2 className="text-xl font-bold">{parent.name}</h2><p className="mt-1 text-sm text-slate-500">{services.length} {services.length === 1 ? "subcategory" : "subcategories"}{!parent.is_active ? " · Category hidden" : ""}</p></div><button onClick={() => edit("category", parent)} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold"><Pencil size={15} /> Edit category</button></div><div className="my-4 flex flex-wrap items-center justify-between gap-3"><Link href={`/admin/service-questions?category=${encodeURIComponent(parent.slug)}`} className="text-sm font-semibold text-red-700 underline">Manage follow-up questions</Link><button onClick={() => edit("subcategory")} className="flex items-center gap-2 rounded-lg bg-slate-950 px-3 py-2 text-sm font-semibold text-white"><Plus size={16} /> Add subcategory</button></div><div className="divide-y">{services.map(s => <div key={s.id} className="flex items-center gap-3 py-4"><span className="w-8 text-sm text-slate-400">{s.display_order}</span><span style={{ color: parent.color }}><SubcategoryIcon slug={s.slug} iconName={s.icon} categorySlug={parent.slug} parentIcon={parent.icon} className="size-5" /></span><div className="flex-1"><strong className="text-sm">{s.name}</strong><p className="mt-1 text-xs text-slate-500">{s.supports_online ? "Online or at a location" : "At a location"}{!s.is_active ? " · Hidden" : ""}</p></div>{!s.is_active && <EyeOff size={16} className="text-slate-400" />}<button aria-label={`Edit ${s.name}`} onClick={() => edit("subcategory", s)} className="rounded-lg border px-3 py-2 text-sm font-semibold">Edit</button></div>)}{!services.length && <p className="py-10 text-center text-sm text-slate-500">No subcategories yet. Add the first service customers can book.</p>}</div></> : <p className="py-12 text-center text-slate-500">Select a category or add a new one.</p>}
      </section>
    </div>
  </div>;
}
