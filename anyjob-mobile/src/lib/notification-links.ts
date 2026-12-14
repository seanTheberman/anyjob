import { router } from "expo-router";
import { Linking } from "react-native";

import { API_URL } from "./config";

const ANYJOB_HOSTS = new Set([
  "www.anyjob.ie",
  "anyjob.ie",
  "anyjob-mu.vercel.app",
]);

type NotificationDestination =
  | { kind: "internal"; href: string }
  | { kind: "external"; url: string };

function withQuery(path: string, source: URL) {
  return `${path}${source.search}`;
}

function nativeDestination(pathname: string, source: URL): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (["/dashboard/mail", "/dashboard/messages", "/pro/messages"].includes(path)) {
    const conversation = source.searchParams.get("conversation");
    return conversation && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(conversation)
      ? `/conversation/${conversation}` : "/(app)/inbox";
  }
  if (path === "/dashboard/account" && source.searchParams.get("tab") === "support") return "/support";
  if (path === "/pro/help") return "/support";
  if (path === "/dashboard/reviews" || path === "/pro/reviews") return "/reviews";
  if (path === "/pro/profile" && ["#verification", "#kyc"].includes(source.hash)) return "/provider/verification";
  const provider = path.match(/^\/providers\/([^/]+)$/);
  if (provider) return withQuery(`/provider/${provider[1]}`, source);
  const request = path.match(/^\/dashboard\/requests\/([^/]+)$/);
  if (request) return withQuery(`/requests/${request[1]}`, source);

  const publicJob = path.match(/^\/tasks\/([^/]+)$/);
  if (publicJob) return withQuery(`/jobs/${publicJob[1]}`, source);
  const providerJob = path.match(/^\/pro\/jobs\/([^/]+)$/);
  if (providerJob) return withQuery(`/jobs/${providerJob[1]}`, source);

  if (/^\/requests\/[^/]+$/.test(path) || /^\/jobs\/[^/]+$/.test(path)) {
    return withQuery(path, source);
  }
  if (/^\/conversation\/[^/]+$/.test(path) || /^\/provider\/[^/]+$/.test(path)) {
    return withQuery(path, source);
  }

  if (path === "/" || path === "/dashboard" || path === "/pro") return "/(app)";
  if (path === "/dashboard/requests") return "/(app)/work";
  if (path === "/dashboard/business") return "/business";
  if (path === "/dashboard/messages" || path === "/pro/messages") return "/(app)/inbox";
  if (path === "/dashboard/notifications" || path === "/pro/notifications") return "/notifications";
  if (path === "/dashboard/account" && source.hash === "#kyc") return "/verification";
  if (path === "/pro/profile" && source.hash === "#verification") return "/provider/verification";
  if (path === "/pro/shifts") return "/shifts";
  if (path === "/pricing") return "/plans";

  const nativePaths = new Set([
    "/business",
    "/earnings",
    "/milestones",
    "/notifications",
    "/plans",
    "/profile",
    "/provider/verification",
    "/reviews",
    "/saved",
    "/security",
    "/services",
    "/shifts",
    "/support",
    "/verification",
  ]);
  return nativePaths.has(path) ? withQuery(path, source) : null;
}

export function resolveNotificationDestination(value: unknown): NotificationDestination | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;

  try {
    const source = raw.startsWith("/") ? new URL(raw, API_URL) : new URL(raw);
    if (source.protocol === "anyjob:") {
      const nativePath = `/${source.hostname}${source.pathname}`.replace(/\/{2,}/g, "/");
      const href = nativeDestination(nativePath, source);
      return href ? { kind: "internal", href } : null;
    }
    if (!/^https?:$/.test(source.protocol)) return null;

    const internal = (ANYJOB_HOSTS.has(source.hostname) || source.origin === new URL(API_URL).origin)
      ? nativeDestination(source.pathname, source)
      : null;
    if (internal) return { kind: "internal", href: internal };
    return { kind: "external", url: source.toString() };
  } catch {
    return null;
  }
}

export async function openNotificationDestination(value: unknown) {
  const destination = resolveNotificationDestination(value);
  if (!destination) {
    router.push("/notifications" as never);
    return;
  }
  if (destination.kind === "internal") {
    router.push(destination.href as never);
    return;
  }
  await Linking.openURL(destination.url);
}
