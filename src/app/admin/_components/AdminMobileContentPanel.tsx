"use client";

import { useMemo, useState } from "react";
import { FileClock, ImageIcon, Plus, RotateCcw, Save, Search, UploadCloud } from "lucide-react";

import {
  customMobileContentDefinition,
  isCustomMobileContentKey,
  type MobileContentDefinition,
} from "@/lib/mobile-content/catalog";
import { SERVICE_ICON_OPTIONS } from "@/lib/mobile-content/service-categories";

type SavedEntry = { key: string; value: string; updatedAt: string | null };
type RevisionBatch = {
  batchId: string;
  status: "draft" | "published" | "rolled_back";
  createdAt: string;
  itemCount: number;
};

export function AdminMobileContentPanel({
  catalog,
  savedEntries,
  revisionBatches,
}: {
  catalog: MobileContentDefinition[];
  savedEntries: SavedEntry[];
  revisionBatches: RevisionBatch[];
}) {
  const saved = useMemo(() => new Map(savedEntries.map((item) => [item.key, item.value])), [savedEntries]);
  const [customDefinitions, setCustomDefinitions] = useState<MobileContentDefinition[]>(() =>
    savedEntries
      .filter((item) => !catalog.some((definition) => definition.key === item.key) && isCustomMobileContentKey(item.key))
      .map((item) => customMobileContentDefinition(item.key)),
  );
  const definitions = useMemo(() => [...catalog, ...customDefinitions], [catalog, customDefinitions]);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries([...catalog, ...savedEntries
      .filter((item) => !catalog.some((definition) => definition.key === item.key) && isCustomMobileContentKey(item.key))
      .map((item) => customMobileContentDefinition(item.key))]
      .map((item) => [item.key, saved.get(item.key) ?? item.defaultValue])),
  );
  const sections = useMemo(() => [...new Set(definitions.map((item) => item.section))], [definitions]);
  const [activeSection, setActiveSection] = useState(sections[0] || "");
  const [customKey, setCustomKey] = useState("");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const visible = definitions.filter((item) => {
    if (item.section !== activeSection) return false;
    const needle = query.trim().toLowerCase();
    return !needle || `${item.label} ${item.key} ${item.description}`.toLowerCase().includes(needle);
  });

  async function save(action: "draft" | "publish") {
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/mobile-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, entries: definitions.map((item) => ({ key: item.key, value: values[item.key] ?? "" })) }),
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.error || "Content could not be published.");
      setMessage({ tone: "success", text: payload.message || "App content published." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Content could not be published." });
    } finally {
      setPending(false);
    }
  }

  async function rollback(batchId: string) {
    if (!window.confirm("Restore the content values that were active before this publish?")) return;
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/mobile-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rollback", batchId }),
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.error || "Content could not be rolled back.");
      setMessage({ tone: "success", text: payload.message || "Content rolled back. Refresh to load restored values." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Content could not be rolled back." });
    } finally {
      setPending(false);
    }
  }

  async function uploadImage(key: string, file: File | null) {
    if (!file) return;
    setUploadingKey(key);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/admin/mobile-content/media", { method: "POST", body: form });
      const payload = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !payload.url) throw new Error(payload.error || "Image upload failed.");
      setValues((current) => ({ ...current, [key]: payload.url || "" }));
      setMessage({ tone: "success", text: "Image uploaded. Publish when the preview is correct." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Image upload failed." });
    } finally {
      setUploadingKey(null);
    }
  }

  function addCustomKey() {
    const key = customKey.trim().toLowerCase();
    if (!isCustomMobileContentKey(key)) {
      setMessage({ tone: "error", text: "Use a key such as ui.header.security.title or ui.action.cancel.label." });
      return;
    }
    if (definitions.some((item) => item.key === key)) {
      setActiveSection("Custom app copy");
      setQuery(key);
      setMessage({ tone: "error", text: "That content key already exists." });
      return;
    }
    const definition = customMobileContentDefinition(key);
    setCustomDefinitions((current) => [...current, definition]);
    setValues((current) => ({ ...current, [key]: "" }));
    setCustomKey("");
    setActiveSection("Custom app copy");
    setQuery("");
    setMessage({ tone: "success", text: "Custom key added. Enter its copy, then publish." });
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="min-w-0">
        <nav aria-label="Content sections" className="space-y-1">
          {sections.map((section) => {
            const active = section === activeSection;
            const count = definitions.filter((item) => item.section === section).length;
            return (
              <button
                key={section}
                type="button"
                onClick={() => setActiveSection(section)}
                className={`flex min-h-10 w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-semibold ${active ? "bg-slate-950 text-white" : "text-slate-700 hover:bg-slate-100"}`}
              >
                <span>{section}</span>
                <span className={active ? "text-slate-300" : "text-slate-400"}>{count}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <section className="min-w-0">
        <div className="mb-4 border-b border-slate-200 pb-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={customKey}
              onChange={(event) => setCustomKey(event.target.value)}
              placeholder="ui.header.security.title"
              className="h-10 min-w-0 flex-1 rounded-md border border-slate-200 px-3 font-mono text-sm outline-none focus:border-red-300 focus:ring-2 focus:ring-red-100"
            />
            <button
              type="button"
              onClick={addCustomKey}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" />
              Add custom app key
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            Shared mobile components resolve keys automatically. Examples: ui.header.security.title, ui.empty.no-jobs.body, ui.action.cancel.label, and ui.field.email.label.
          </p>
        </div>
        {revisionBatches.length ? (
          <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileClock className="h-4 w-4" />
              Recent revisions
            </div>
            <div className="grid gap-2 lg:grid-cols-2">
              {revisionBatches.slice(0, 6).map((batch) => (
                <div key={batch.batchId} className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">{batch.status.replace("_", " ")} · {batch.itemCount} entries</p>
                    <p className="mt-0.5 text-slate-500">{new Date(batch.createdAt).toLocaleString()}</p>
                  </div>
                  {batch.status === "published" ? (
                    <button type="button" disabled={pending} onClick={() => void rollback(batch.batchId)} className="font-semibold text-red-700 hover:text-red-800 disabled:opacity-50">
                      Roll back
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-950">{activeSection}</h2>
            <p className="mt-1 text-sm text-slate-500">Changes appear after the app refreshes its content cache.</p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find content"
              className="h-10 w-full rounded-md border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-red-300 focus:ring-2 focus:ring-red-100"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {visible.map((item) => (
            <div key={item.key} className="grid gap-3 py-5 lg:grid-cols-[minmax(180px,0.42fr)_minmax(0,1fr)]">
              <div className="min-w-0">
                <label htmlFor={item.key} className="text-sm font-semibold text-slate-900">{item.label}</label>
                <p className="mt-1 text-xs leading-5 text-slate-500">{item.description}</p>
                <code className="mt-2 block break-all text-[11px] text-slate-400">{item.key}</code>
              </div>
              <div className="min-w-0">
                {item.control === "icon" ? (
                  <select
                    id={item.key}
                    value={values[item.key] ?? item.defaultValue}
                    onChange={(event) => setValues((current) => ({ ...current, [item.key]: event.target.value }))}
                    className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-red-300 focus:ring-2 focus:ring-red-100"
                  >
                    {SERVICE_ICON_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : item.control === "toggle" ? (
                  <label className="inline-flex min-h-10 items-center gap-3 rounded-md border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700">
                    <input
                      id={item.key}
                      type="checkbox"
                      checked={(values[item.key] ?? item.defaultValue) !== "false"}
                      onChange={(event) => setValues((current) => ({ ...current, [item.key]: String(event.target.checked) }))}
                      className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-200"
                    />
                    Visible on web and mobile
                  </label>
                ) : item.control === "number" ? (
                  <input
                    id={item.key}
                    type="number"
                    min={1}
                    step={1}
                    value={values[item.key] ?? item.defaultValue}
                    onChange={(event) => setValues((current) => ({ ...current, [item.key]: event.target.value }))}
                    className="h-10 w-full rounded-md border border-slate-200 px-3 text-sm outline-none focus:border-red-300 focus:ring-2 focus:ring-red-100"
                  />
                ) : item.type === "textarea" ? (
                  <textarea
                    id={item.key}
                    value={values[item.key] ?? ""}
                    onChange={(event) => setValues((current) => ({ ...current, [item.key]: event.target.value }))}
                    rows={3}
                    className="min-h-24 w-full rounded-md border border-slate-200 px-3 py-2 text-sm leading-6 outline-none focus:border-red-300 focus:ring-2 focus:ring-red-100"
                  />
                ) : (
                  <div className="relative">
                    {item.type === "url" ? <ImageIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /> : null}
                    <input
                      id={item.key}
                      type={item.type === "url" ? "url" : "text"}
                      value={values[item.key] ?? ""}
                      onChange={(event) => setValues((current) => ({ ...current, [item.key]: event.target.value }))}
                      className={`h-10 w-full rounded-md border border-slate-200 pr-3 text-sm outline-none focus:border-red-300 focus:ring-2 focus:ring-red-100 ${item.type === "url" ? "pl-9" : "pl-3"}`}
                    />
                    {item.type === "url" ? (
                      <label className="mt-2 inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                        <UploadCloud className="h-4 w-4" />
                        {uploadingKey === item.key ? "Uploading..." : "Upload image"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          disabled={uploadingKey !== null}
                          onChange={(event) => void uploadImage(item.key, event.target.files?.[0] || null)}
                          className="sr-only"
                        />
                      </label>
                    ) : null}
                    {item.type === "url" && (values[item.key] || item.defaultValue) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={values[item.key] || item.defaultValue} alt="" className="mt-3 max-h-36 rounded-md border border-slate-200 object-cover" />
                    ) : null}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setValues((current) => ({ ...current, [item.key]: item.defaultValue }))}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore default
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="sticky bottom-0 flex flex-col gap-3 border-t border-slate-200 bg-white/95 pb-20 pt-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:pb-4 sm:pr-44">
          <div aria-live="polite" className={`text-sm font-medium ${message?.tone === "error" ? "text-red-700" : "text-emerald-700"}`}>
            {message?.text}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={pending}
              onClick={() => void save("draft")}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              Save draft
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void save("publish")}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {pending ? "Saving..." : "Publish web & mobile content"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
