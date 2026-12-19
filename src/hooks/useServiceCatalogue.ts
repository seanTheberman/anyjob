"use client";
import { useEffect, useSyncExternalStore } from "react";
import { bundledCatalogue, type ServiceCatalogue } from "@/lib/service-catalogue/model";

let catalogue = bundledCatalogue;
let pending: Promise<void> | null = null;
let refreshedAt = 0;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export async function refreshServiceCatalogue(force = false) {
  if (pending) return pending;
  if (!force && Date.now() - refreshedAt < 15000) return;
  pending = fetch("/api/service-catalogue", { cache: "no-store" }).then(async response => {
    if (!response.ok) return;
    const data: ServiceCatalogue = await response.json();
    if (!Array.isArray(data.categories) || !data.subcategories) return;
    catalogue = data; refreshedAt = Date.now(); listeners.forEach(listener => listener());
  }).catch(() => undefined).finally(() => { pending = null; });
  return pending;
}
export function useServiceCatalogue() {
  const data = useSyncExternalStore(subscribe, () => catalogue, () => bundledCatalogue);
  useEffect(() => {
    void refreshServiceCatalogue();
    const refresh = () => { void refreshServiceCatalogue(); };
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => { window.removeEventListener("focus", refresh); window.clearInterval(timer); };
  }, []);
  return { ...data, CATEGORIES: data.categories, SUBCATEGORIES: data.subcategories };
}
