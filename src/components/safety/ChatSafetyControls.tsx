"use client";

import { useState } from "react";
import { Ban, Flag, ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const buttonClass = "inline-flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold disabled:opacity-50";

async function safetyRequest(path: string, method: string, body?: unknown) {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Could not update safety settings. Try again.");
  return payload;
}

export function ChatSafetyActions({ targetUserId, conversationId, onBlocked }: {
  targetUserId: string;
  conversationId: string;
  onBlocked: () => void;
}) {
  const [mode, setMode] = useState<"block" | "report" | null>(null);
  const [reason, setReason] = useState("other");
  const [details, setDetails] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!mode || pending) return;
    setPending(true); setError("");
    try {
      await safetyRequest("/api/safety", "POST", { action: mode, targetUserId, conversationId, reason, details, sourcePath: window.location.pathname });
      if (mode === "block") onBlocked();
      setNotice(mode === "report" ? "Report sent to the safety team." : "User blocked.");
      setMode(null); setDetails("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit. Try again.");
    } finally { setPending(false); }
  }

  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" className={buttonClass} title="Report user" onClick={() => { setError(""); setMode("report"); }}><Flag className="h-4 w-4" /><span>Report</span></button>
    <button type="button" className={buttonClass} title="Block user" onClick={() => { setError(""); setMode("block"); }}><Ban className="h-4 w-4" /><span>Block</span></button>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <Dialog open={mode !== null} onOpenChange={open => { if (!open && !pending) setMode(null); }}>
      <DialogContent className="rounded-lg">
        <DialogTitle>{mode === "block" ? "Block user?" : "Report user"}</DialogTitle>
        <DialogDescription>{mode === "block" ? "Messages between you will be unavailable. You can undo this from Blocked users." : "This report is sent privately to the AnyJob safety team."}</DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          {mode === "report" && <>
            <label className="block space-y-1">Reason
              <select aria-label="Report reason" value={reason} onChange={event => setReason(event.target.value)} className="w-full rounded-md border p-2">
                <option value="other">Other</option><option value="harassment">Harassment</option><option value="scam_or_fraud">Scam or fraud</option><option value="inappropriate_content">Inappropriate content</option><option value="safety_concern">Safety concern</option>
              </select>
            </label>
            <label className="block space-y-1">Details
              <textarea aria-label="Report details" maxLength={2000} rows={4} value={details} onChange={event => setDetails(event.target.value)} className="w-full rounded-md border p-2" />
            </label>
          </>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} className={buttonClass} onClick={() => setMode(null)}>Cancel</button>
            <button type="submit" disabled={pending} className={`${buttonClass} bg-red-600 text-white`}>{pending ? "Saving..." : mode === "block" ? "Confirm block" : "Send report"}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

export function BlockedUsers({ onUnblocked }: { onUnblocked: () => void }) {
  const [open, setOpen] = useState(false);
  const [blocks, setBlocks] = useState<{ blocked_user_id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  async function show() {
    setOpen(true); setLoading(true); setError("");
    try { setBlocks((await safetyRequest("/api/safety", "GET")).blocks || []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load blocked users."); }
    finally { setLoading(false); }
  }
  async function unblock(id: string) {
    setPending(id); setError("");
    try {
      await safetyRequest(`/api/safety?targetUserId=${encodeURIComponent(id)}`, "DELETE");
      setBlocks(current => current.filter(row => row.blocked_user_id !== id));
      onUnblocked();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not unblock user."); }
    finally { setPending(""); }
  }
  return <>
    <button type="button" className={buttonClass} onClick={show} title="Manage blocked users"><ShieldCheck className="h-4 w-4" />Blocked users</button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[80dvh] overflow-y-auto rounded-lg">
        <DialogTitle>Blocked users</DialogTitle>
        <DialogDescription>Manage accounts you have blocked.</DialogDescription>
        {loading ? <p role="status">Loading...</p> : !error && !blocks.length ? <p>No blocked users.</p> : null}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {blocks.map(row => <div key={row.blocked_user_id} className="flex min-w-0 items-center justify-between gap-3 border-b py-2">
          <span className="min-w-0 break-words">{row.name}</span>
          <button type="button" className={buttonClass} disabled={Boolean(pending)} onClick={() => unblock(row.blocked_user_id)}>{pending === row.blocked_user_id ? "Saving..." : "Unblock"}</button>
        </div>)}
      </DialogContent>
    </Dialog>
  </>;
}
