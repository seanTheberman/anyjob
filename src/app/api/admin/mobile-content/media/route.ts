import { v2 as cloudinary } from "cloudinary";
import { NextResponse } from "next/server";

import { adminForbidden, getAdminApiUser, logAdminAction } from "@/lib/auth/admin-api";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const admin = await getAdminApiUser();
    if (!admin) return adminForbidden();
    const form = await request.formData() as unknown as { get(name: string): unknown };
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose an image." }, { status: 400 });
    if (!ALLOWED_TYPES.has(file.type)) return NextResponse.json({ error: "Use a JPG, PNG, WebP, or GIF image." }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "Image must be 5MB or smaller." }, { status: 400 });
    if (!process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return NextResponse.json({ error: "Cloudinary is not configured on this server." }, { status: 503 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploaded = await new Promise<any>((resolve, reject) => {
      cloudinary.uploader.upload_stream({
        folder: "anyjob/admin-content",
        resource_type: "image",
        transformation: [{ width: 1600, height: 1600, crop: "limit", quality: "auto", fetch_format: "auto" }],
      }, (error, result) => error ? reject(error) : resolve(result)).end(buffer);
    });
    const row = {
      public_id: uploaded.public_id,
      secure_url: uploaded.secure_url,
      format: uploaded.format || null,
      width: uploaded.width || null,
      height: uploaded.height || null,
      bytes: uploaded.bytes || null,
      uploaded_by: admin.id,
    };
    const supabase = createAdminSupabaseClient() as any;
    const { error } = await supabase.from("app_content_media").upsert(row, { onConflict: "public_id" });
    if (error) {
      await cloudinary.uploader.destroy(uploaded.public_id).catch(() => undefined);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    await logAdminAction({ actorId: admin.id, action: "mobile_content.media_upload", targetType: "app_content_media", targetId: uploaded.public_id });
    return NextResponse.json({ ok: true, url: uploaded.secure_url, media: row });
  } catch (error) {
    console.error("Admin content media upload failed:", error);
    return NextResponse.json({ error: "Image upload failed." }, { status: 500 });
  }
}
