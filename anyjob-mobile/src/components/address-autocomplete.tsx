import React, { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { Field } from "@/components/ui";
import { api } from "@/lib/api";
export function AddressAutocomplete({ value, onChangeText, country = "IE", label = "Full address" }: { value: string; onChangeText: (value: string) => void; country?: string; label?: string }) {
  const [suggestions, setSuggestions] = useState<{id: string; label: string}[]>([]);
  const [edited,setEdited] = useState(false);
  const [selected, setSelected] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    setSuggestions([]); setUnavailable(false);
    if (!edited || value.trim().length < 3 || selected === value) return;
    let active = true;
    const timer = setTimeout(async () => {
      try { const result = await api<{suggestions: {id: string; label: string}[]}>(`/api/location/autocomplete?${new URLSearchParams({q:value,country})}`); if (active) setSuggestions(result.suggestions); }
      catch { if (active) setUnavailable(true); }
    }, 600);
    return () => { active = false; clearTimeout(timer); };
  }, [value, country, selected, edited]);
  return <View style={{gap:8}}><Field label={label} value={value} onChangeText={text => { setEdited(true); setSelected(""); onChangeText(text); }} />
    {suggestions.map(item => <Pressable key={item.id} accessibilityRole="button" onPress={() => { setSelected(item.label); onChangeText(item.label); setSuggestions([]); }} style={{padding:12,borderWidth:1,borderColor:'#d1d5db',borderRadius:8}}><Text>{item.label}</Text></Pressable>)}
    {unavailable ? <Text>Suggestions are unavailable. You can type your full address.</Text> : null}
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://locationiq.com')}><Text style={{fontSize:12,textDecorationLine:'underline'}}>Search by LocationIQ.com</Text></Pressable>
  </View>;
}
