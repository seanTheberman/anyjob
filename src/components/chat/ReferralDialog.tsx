"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { ChatSendAttempt } from "@/lib/chat/attachments";
import { referralAttempt, sendReferral } from "@/lib/chat/referral";

type Provider = { id: string; name: string };

export function ReferralDialog({ conversationId, excludedIds, onClose, onSent }: {
  conversationId: string; excludedIds: string[]; onClose: () => void; onSent: (message: any) => void;
}) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [query, setQuery] = useState("");
  const [providerId, setProviderId] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const attempt = useRef<ChatSendAttempt | null>(null);
  const inFlight = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    void fetch("/api/providers", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.providers)) throw new Error("Freelancers could not be loaded.");
        if (!controller.signal.aborted) setProviders(data.providers.map((row: any) => ({ id: row.id, name: row.name || "Freelancer" })));
      }).catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Freelancers could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reload]);

  const available = providers.filter(provider => !excludedIds.includes(provider.id));
  const filtered = available.filter(provider => provider.name.toLowerCase().includes(query.toLowerCase()));
  const selected = available.find(provider => provider.id === providerId);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || inFlight.current) return;
    inFlight.current = true; setSending(true); setError("");
    try {
      attempt.current = referralAttempt(attempt.current, conversationId, selected, note, window.location.origin);
      const message = await sendReferral(attempt.current);
      onSent(message); onClose();
    } catch (error) { setError(error instanceof Error ? error.message : "Recommendation was not sent. Please retry."); }
    finally { inFlight.current = false; setSending(false); }
  };

  return <dialog ref={dialog} aria-labelledby="referral-title" onCancel={event => { event.preventDefault(); if (!inFlight.current) onClose(); }}
    className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl bg-white p-6 text-gray-900 shadow-xl backdrop:bg-black/50 dark:bg-gray-900 dark:text-white">
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 id="referral-title" className="text-lg font-semibold">Recommend a freelancer</h2>
      <button type="button" aria-label="Close recommendation" disabled={sending} onClick={onClose}><X className="h-5 w-5" /></button>
    </div>
    <p className="mb-4 text-sm text-gray-500">Share a public freelancer profile in this conversation. This does not transfer the booking or contact the freelancer.</p>
    <form onSubmit={submit} className="space-y-4">
      <label className="block text-sm">Search freelancers
        <input autoFocus value={query} onChange={event => setQuery(event.target.value)} disabled={sending} className="mt-1 w-full rounded-lg border p-2 dark:bg-gray-800" />
      </label>
      {loading ? <p role="status">Loading freelancers…</p> : <label className="block text-sm">Freelancer
        <select required value={providerId} onChange={event => setProviderId(event.target.value)} disabled={sending} className="mt-1 w-full rounded-lg border p-2 dark:bg-gray-800">
          <option value="">Choose a freelancer</option>
          {selected && !filtered.some(row => row.id === selected.id) && <option value={selected.id}>{selected.name}</option>}
          {filtered.map(provider => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
        </select>
      </label>}
      {!loading && filtered.length === 0 && <p className="text-sm">No matching freelancers available in your marketplace.</p>}
      <label className="block text-sm">Note (optional)
        <textarea value={note} maxLength={1000} onChange={event => setNote(event.target.value)} disabled={sending} rows={3} className="mt-1 w-full rounded-lg border p-2 dark:bg-gray-800" />
      </label>
      {error && <div role="alert" className="text-sm text-red-600">{error}{providers.length === 0 && <button type="button" onClick={() => setReload(value => value + 1)} className="ml-2 underline">Reload freelancers</button>}</div>}
      <div className="flex gap-3">
        <button type="button" disabled={sending} onClick={onClose} className="flex-1 rounded-lg border p-2">Cancel</button>
        <button type="submit" disabled={!selected || loading || sending} className="flex-1 rounded-lg bg-red-600 p-2 text-white disabled:opacity-50">{sending ? "Sending…" : "Send recommendation"}</button>
      </div>
    </form>
  </dialog>;
}
