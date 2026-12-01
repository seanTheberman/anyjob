import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { AdminActionButton } from "./AdminActionButton";

interface StatCardProps {
  label: string;
  value: string;
  delta: string;
  detail: string;
  tone?: string;
  href?: string;
}

export function StatCard({ label, value, delta, detail, tone = "text-emerald-700", href }: StatCardProps) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm font-medium text-slate-600">{label}</p>
        <span className={cn("rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold", tone)}>{delta}</span>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight text-slate-950">{value}</p>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{detail}</p>
        {href ? <span className="text-xs font-semibold text-red-600 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Open</span> : null}
      </div>
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="group block rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-red-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
      >
        {content}
      </Link>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      {content}
    </div>
  );
}

interface AdminTableProps {
  columns: string[];
  rows: string[][];
  actionLabel?: string;
  rowHrefs?: Array<string | null | undefined>;
  hideActions?: boolean;
}

export function AdminTable({ columns, rows, actionLabel = "Action", rowHrefs = [], hideActions = false }: AdminTableProps) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50">
            <tr>
              {columns.map((column) => (
                <th key={column} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {column}
                </th>
              ))}
              {!hideActions ? (
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {actionLabel}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, rowIndex) => (
              <tr key={`${row.join("-")}-${rowIndex}`} className="hover:bg-slate-50">
                {row.slice(0, -1).map((cell, index) => (
                  <td key={`${cell}-${index}`} className="px-4 py-4 text-sm text-slate-700">
                    {index === row.length - 2 ? <StatusBadge value={cell} /> : cell}
                  </td>
                ))}
                {!hideActions ? <td className="px-4 py-4 text-right">
                  {rowHrefs[rowIndex] ? (
                    <Link href={rowHrefs[rowIndex] || "#"} className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50">
                      {row[row.length - 1]}
                    </Link>
                  ) : (
                    <AdminActionButton label={row[row.length - 1]} context={row[0] || "selected row"} />
                  )}
                </td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const lower = value.toLowerCase();
  const className = lower.includes("pending") || lower.includes("held") || lower.includes("watch")
    ? "border-amber-200 bg-amber-50 text-amber-800"
    : lower.includes("dispute") || lower.includes("urgent") || lower.includes("high")
      ? "border-red-200 bg-red-50 text-red-800"
      : lower.includes("verified") || lower.includes("active") || lower.includes("paid") || lower.includes("completed") || lower.includes("enabled") || lower.includes("strong")
        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
        : "border-slate-200 bg-slate-50 text-slate-700";

  return <Badge variant="outline" className={className}>{value}</Badge>;
}

export function Toolbar({ children }: { children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-end">
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function AdminButtonLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-slate-950 px-3 text-sm font-medium text-white transition-colors hover:bg-slate-800"
    >
      {children}
    </Link>
  );
}
