import { createHmac, timingSafeEqual } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { usersHaveBlockedEachOther } from "@/lib/safety/blocks";
import { CHAT_FILE_LIMIT, CHAT_FILE_TYPES, type ChatAttachment } from "./attachments";

export class ChatFileError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export function chatCloudinary() {
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!apiSecret || !process.env.CLOUDINARY_API_KEY || !process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME) {
    throw new ChatFileError("File service is unavailable. Please retry later.", 503);
  }
  cloudinary.config({ cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY, api_secret: apiSecret, secure: true });
  return cloudinary;
}

export async function requireChatFileAccess(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>, userId: string, conversationId: string,
) {
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) throw new ChatFileError("Invalid conversation", 400);
  const { data: conversation, error } = await supabase.from("eloo_conversations").select("client_id,provider_id,bid_id,is_active")
    .eq("id", conversationId).or(`client_id.eq.${userId},provider_id.eq.${userId}`).maybeSingle();
  if (error) throw new ChatFileError("Could not verify conversation access. Please retry.", 503);
  if (!conversation || (conversation.client_id !== userId && conversation.provider_id !== userId)) throw new ChatFileError("Conversation not found", 404);
  const otherId = conversation.client_id === userId ? conversation.provider_id : conversation.client_id;
  if (await usersHaveBlockedEachOther(userId, otherId)) throw new ChatFileError("This conversation is blocked.", 403);
  if (!conversation.is_active) throw new ChatFileError("This conversation is no longer active.", 403);
  if (conversation.bid_id) {
    const { data: bid, error: bidError } = await supabase.from("bids").select("status").eq("id", conversation.bid_id).maybeSingle();
    if (bidError || bid?.status !== "accepted") throw new ChatFileError("Chat unlocks after acceptance and payment.", 403);
  }
}

export function chatFileFormat(bytes: Buffer, contentType: string): string | null {
  if (contentType === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-") return "pdf";
  if (contentType === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (contentType === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "png";
  if (contentType === "image/webp" && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "webp";
  return null;
}

export function chatFileReceipt(file: Omit<ChatAttachment, "receipt">, conversationId: string, senderId: string) {
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!secret) throw new ChatFileError("File service is unavailable.", 503);
  return createHmac("sha256", secret).update(JSON.stringify([
    "anyjob-private-chat-v1", conversationId, senderId, file.publicId, file.name, file.size, file.contentType,
  ])).digest("hex");
}

export function verifiedChatAttachments(value: unknown, conversationId: string, senderId: string): ChatAttachment[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 1) throw new ChatFileError("Send one attachment at a time.", 400);
  return value.map((item) => {
    if (!item || typeof item !== "object" || typeof item.publicId !== "string" ||
      !item.publicId.startsWith(`anyjob/private-chat/${conversationId}/${senderId}/`) ||
      !/^[a-zA-Z0-9/_.-]+$/.test(item.publicId) || item.publicId.includes("..") ||
      typeof item.name !== "string" || !item.name || item.name.length > 180 ||
      !Number.isInteger(item.size) || item.size < 1 || item.size > CHAT_FILE_LIMIT ||
      !CHAT_FILE_TYPES.includes(item.contentType) || typeof item.receipt !== "string" || !/^[a-f0-9]{64}$/.test(item.receipt)) {
      throw new ChatFileError("Invalid attachment. Please upload the file again.", 400);
    }
    const file = { publicId: item.publicId, name: item.name, size: item.size, contentType: item.contentType };
    const expected = chatFileReceipt(file, conversationId, senderId);
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(item.receipt))) throw new ChatFileError("Attachment verification failed.", 400);
    return { ...file, receipt: item.receipt };
  });
}
