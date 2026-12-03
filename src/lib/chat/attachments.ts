export const CHAT_FILE_LIMIT = 3 * 1024 * 1024;
export const CHAT_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export interface ChatAttachment {
  publicId: string;
  name: string;
  size: number;
  contentType: string;
  receipt: string;
}

export interface ChatSendAttempt {
  id: string;
  conversationId: string;
  content: string;
  file: File | null;
  attachment?: ChatAttachment;
}

export function chatSendAttempt(previous: ChatSendAttempt | null, conversationId: string, content: string, file: File | null): ChatSendAttempt {
  return previous?.conversationId === conversationId && previous.content === content && previous.file === file
    ? previous : { id: crypto.randomUUID(), conversationId, content, file };
}

export async function chatSendPayload(attempt: ChatSendAttempt) {
  if (attempt.file && !attempt.attachment) attempt.attachment = await uploadChatAttachment(attempt.conversationId, attempt.file);
  return { message_id: attempt.id, conversation_id: attempt.conversationId, content: attempt.content,
    attachments: attempt.attachment ? [attempt.attachment] : [] };
}

export async function uploadChatAttachment(conversationId: string, file: File): Promise<ChatAttachment> {
  if (!CHAT_FILE_TYPES.includes(file.type) || file.size < 1 || file.size > CHAT_FILE_LIMIT) {
    throw new Error("Choose a PDF, JPG, PNG or WebP file under 3MB.");
  }
  const form = new FormData();
  form.set("file", file);
  const response = await fetch(`/api/chat/attachments?conversation_id=${encodeURIComponent(conversationId)}`, {
    method: "POST", body: form, signal: AbortSignal.timeout(45000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.attachment) throw new Error(payload.error || "File upload failed. Please retry.");
  return payload.attachment;
}
