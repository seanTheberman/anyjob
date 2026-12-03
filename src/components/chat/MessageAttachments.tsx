import { Download } from "lucide-react";

export function MessageAttachments({ messageId, attachments }: { messageId: string; attachments?: unknown[] }) {
  if (!Array.isArray(attachments) || !attachments.length) return null;
  const file = attachments[0] as { name?: unknown; receipt?: unknown } | null;
  if (!file || typeof file.name !== "string" || typeof file.receipt !== "string") return null;
  return <a href={`/api/chat/attachments?message_id=${encodeURIComponent(messageId)}`} className="mt-2 flex min-w-0 items-center gap-2 underline" target="_blank" rel="noopener noreferrer">
    <Download aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="break-all text-sm">{file.name}</span>
  </a>;
}
