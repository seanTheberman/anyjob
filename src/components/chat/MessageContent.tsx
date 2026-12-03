"use client";
import Link from "next/link";

export function MessageContent({ content }: { content: string }) {
  return <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{content.split("\n").map((line, index) => {
    let profilePath: string | null = null;
    try {
      const url = new URL(line);
      const trusted = ["www.anyjob.ie", "anyjob.ie"].includes(url.hostname) ||
        (typeof window !== "undefined" && url.origin === window.location.origin);
      if (trusted && /^https?:$/.test(url.protocol) && /^\/providers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.pathname)) profilePath = url.pathname;
    } catch { /* Ordinary message text. */ }
    return <span key={index}>{index > 0 ? "\n" : ""}{profilePath ? <Link href={profilePath} className="underline">View freelancer profile</Link> : line}</span>;
  })}</p>;
}
