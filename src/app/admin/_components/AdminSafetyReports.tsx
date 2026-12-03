"use client";

import { useState } from "react";
import { ShieldAlert } from "lucide-react";

import { StatusBadge } from "./AdminPrimitives";

export type AdminSafetyReport = {
  id: string;
  reporterId: string | null;
  reportedUserId: string | null;
  reporterEmail: string;
  reason: string;
  details: string;
  status: string;
  createdAt: string;
};

const statuses = ["open", "reviewing", "actioned", "dismissed"];

function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function AdminSafetyReports({ reports: initialReports }: { reports: AdminSafetyReport[] }) {
  const [reports, setReports] = useState(initialReports);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function updateStatus(reportId: string, status: string) {
    setPending(reportId);
    setMessage("");
    const response = await fetch("/api/admin/safety/reports", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportId, status }),
    });
    const body = await response.json().catch(() => ({}));
    setPending(null);
    if (!response.ok) {
      setMessage(body.error || "Safety report update failed.");
      return;
    }
    setReports((current) => current.map((report) => report.id === reportId ? { ...report, status: body.report.status } : report));
    setMessage("Safety report updated and the reporter was notified.");
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-200 p-4">
        <ShieldAlert className="h-5 w-5 text-red-600" />
        <div>
          <h2 className="font-semibold text-slate-950">Safety reports</h2>
          <p className="text-sm text-slate-500">Review user reports and keep the reporter informed.</p>
        </div>
      </div>
      {message ? <p className="border-b border-slate-100 px-4 py-2 text-sm text-slate-700">{message}</p> : null}
      <div className="divide-y divide-slate-100">
        {reports.length ? reports.map((report) => (
          <div key={report.id} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_180px] lg:items-center">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge value={label(report.status)} />
                <span className="text-xs font-semibold text-slate-500">{label(report.reason)}</span>
                <span className="text-xs text-slate-400">{new Date(report.createdAt).toLocaleString()}</span>
              </div>
              <p className="mt-2 text-sm text-slate-700">{report.details || "No additional details supplied."}</p>
              <p className="mt-1 text-xs text-slate-500">Reporter: {report.reporterEmail || report.reporterId || "Deleted account"}</p>
            </div>
            <select
              aria-label="Safety report status"
              value={report.status}
              disabled={pending === report.id}
              onChange={(event) => updateStatus(report.id, event.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
            >
              {statuses.map((status) => <option key={status} value={status}>{label(status)}</option>)}
            </select>
          </div>
        )) : <p className="p-4 text-sm text-slate-500">No safety reports are waiting.</p>}
      </div>
    </section>
  );
}
