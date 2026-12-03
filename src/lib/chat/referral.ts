import { chatSendAttempt, chatSendPayload, type ChatSendAttempt } from "./attachments";

export function referralContent(provider: { id: string; name: string }, note: string, origin: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(provider.id)) throw new Error("Choose a freelancer from the list.");
  if (note.trim().length > 1000) throw new Error("Keep the note under 1,000 characters.");
  const url = new URL(`/providers/${provider.id}`, origin);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Invalid profile link.");
  const name = provider.name.replace(/[\r\n]/g, " ").slice(0, 150);
  return `Recommended freelancer: ${name}\n${url.href}${note.trim() ? `\n\n${note.trim()}` : ""}`;
}

export function referralAttempt(previous: ChatSendAttempt | null, conversationId: string, provider: { id: string; name: string }, note: string, origin: string) {
  return chatSendAttempt(previous, conversationId, referralContent(provider, note, origin), null);
}

export async function sendReferral(attempt: ChatSendAttempt) {
  const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(await chatSendPayload(attempt)), signal: AbortSignal.timeout(25000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.message?.id) throw new Error(payload.error || "Recommendation was not confirmed. Please retry.");
  return payload.message;
}
