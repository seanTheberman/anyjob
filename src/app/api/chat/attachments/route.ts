import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CHAT_FILE_LIMIT, CHAT_FILE_TYPES } from "@/lib/chat/attachments";
import { chatCloudinary, chatFileFormat, chatFileReceipt, ChatFileError, requireChatFileAccess, verifiedChatAttachments } from "@/lib/chat/attachment-server";

export const runtime = "nodejs";

function failure(error: unknown) {
  if (error instanceof ChatFileError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("Private chat attachment failed:", error);
  return NextResponse.json({ error: "File could not be processed. Please retry." }, { status: 500 });
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) throw new ChatFileError("Unauthorized", 401);
    const conversationId = request.nextUrl.searchParams.get("conversation_id") || "";
    await requireChatFileAccess(supabase, user.id, conversationId);
    const cloud = chatCloudinary();
    if (Number(request.headers.get("content-length")) > CHAT_FILE_LIMIT + 65536) throw new ChatFileError("File must be under 3MB.", 413);
    const form = await request.formData() as unknown as globalThis.FormData;
    const file = form.get("file");
    if (!file || typeof file === "string" || file.size < 1 || file.size > CHAT_FILE_LIMIT || !CHAT_FILE_TYPES.includes(file.type)) {
      throw new ChatFileError("Choose a PDF, JPG, PNG or WebP file under 3MB.", 400);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const format = chatFileFormat(buffer, file.type);
    if (!format) throw new ChatFileError("File contents do not match its type.", 400);
    const publicId = `anyjob/private-chat/${conversationId}/${user.id}/${randomUUID()}.${format}`;
    // Raw authenticated assets avoid public originals and generated image transformations.
    await new Promise<void>((resolve, reject) => {
      cloud.uploader.upload_stream({ public_id: publicId, resource_type: "raw", type: "authenticated", overwrite: false, timeout: 30000 },
        (uploadError, result) => uploadError || !result ? reject(uploadError || new Error("Empty upload response")) : resolve()).end(buffer);
    });
    const attachment = { publicId, name: file.name.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 180) || `attachment.${format}`,
      contentType: file.type, size: file.size };
    return NextResponse.json({ attachment: { ...attachment, receipt: chatFileReceipt(attachment, conversationId, user.id) } },
      { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error); }
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) throw new ChatFileError("Unauthorized", 401);
    const messageId = request.nextUrl.searchParams.get("message_id");
    if (!messageId || !/^[0-9a-f-]{36}$/i.test(messageId)) throw new ChatFileError("Invalid message", 400);
    const { data: message, error: messageError } = await supabase.from("eloo_messages")
      .select("conversation_id,sender_id,attachments").eq("id", messageId).maybeSingle();
    if (messageError || !message) throw new ChatFileError("Attachment not found", 404);
    await requireChatFileAccess(supabase, user.id, message.conversation_id);
    const [attachment] = verifiedChatAttachments(message.attachments, message.conversation_id, message.sender_id);
    if (!attachment) throw new ChatFileError("Attachment not found", 404);
    const url = chatCloudinary().utils.private_download_url(attachment.publicId, "", {
      resource_type: "raw", type: "authenticated", attachment: true, expires_at: Math.floor(Date.now() / 1000) + 60,
    });
    // Proxy the file: the browser never receives a reusable storage URL.
    const upstream = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(25000), redirect: "error" });
    if (!upstream.ok || !upstream.body) throw new ChatFileError("File download is temporarily unavailable.", 502);
    return new NextResponse(upstream.body, { headers: {
      "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(attachment.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`,
    } });
  } catch (error) { return failure(error); }
}
