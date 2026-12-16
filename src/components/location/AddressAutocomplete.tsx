"use client";
import { useEffect, useId, useState } from "react";

import type { AddressSuggestion as Suggestion } from '@/lib/location/address-details';
export function AddressAutocomplete({ value, onChange, onSelect, country = "IE", label = "Full address" }: { value: string; onChange: (value: string) => void; onSelect?: (item: Suggestion) => void; country?: string; label?: string }) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [selected, setSelected] = useState("");
  useEffect(() => {
    setSuggestions([]); setUnavailable(false);
    if (!focused || value.trim().length < 3 || value === selected) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        let response = await fetch(`/api/location/autocomplete?${new URLSearchParams({ q: value, country })}`, { signal: controller.signal });
        if (response.status === 429) {
          await new Promise(resolve => setTimeout(resolve, 1100));
          if (controller.signal.aborted) return;
          response = await fetch(`/api/location/autocomplete?${new URLSearchParams({ q: value, country })}`, { signal: controller.signal });
        }
        const result = await response.json();
        if (!controller.signal.aborted) { setSuggestions(response.ok ? result.suggestions || [] : []); setUnavailable(!response.ok); }
      } catch { if (!controller.signal.aborted) setUnavailable(true); }
    }, 600);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [value, country, focused, selected]);
  return <div className="space-y-2">
    <label htmlFor={id} className="text-sm font-semibold">{label}</label>
    <input id={id} value={value} autoComplete="street-address" onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setFocused(false); }} onKeyDown={e => { if (e.key === "Escape") setFocused(false); }} onChange={e => { setSelected(""); onChange(e.target.value); }} className="w-full rounded-md border border-gray-300 bg-white px-3 py-3 text-gray-900" aria-describedby={`${id}-help`} aria-controls={`${id}-suggestions`} />
    {focused && suggestions.length > 0 ? <ul id={`${id}-suggestions`} aria-label="Address suggestions" className="rounded-md border bg-white shadow-sm">{suggestions.map(item => <li key={item.id}><button type="button" className="w-full px-3 py-3 text-left text-sm text-gray-900 hover:bg-gray-100 focus:bg-gray-100" onMouseDown={e => e.preventDefault()} onClick={() => { setSelected(item.label); onChange(item.label); onSelect?.(item); setSuggestions([]); setFocused(false); }}>{item.label}</button></li>)}</ul> : null}
    <p id={`${id}-help`} className="text-xs text-gray-500">{unavailable ? "Suggestions are temporarily unavailable. You can type your full address." : "Start typing or enter your address manually."} <a href="https://locationiq.com" target="_blank" rel="noreferrer" className="underline">Search by LocationIQ.com</a></p>
  </div>;
}
