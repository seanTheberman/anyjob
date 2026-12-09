import * as WebBrowser from "expo-web-browser";
import { Check } from "lucide-react-native";
import { Alert, Pressable, Text, View } from "react-native";
import { API_URL } from "@/lib/config";
import { JOB_POSTING_TERMS_PATH } from "@/lib/legal/job-posting-terms";
import { useAppTheme } from "@/providers/theme-provider";

export function JobPostingTerms({ checked, onChange, disabled = false }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={{ gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.soft }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="I agree to the AnyJob Terms & Conditions for this job post"
        accessibilityState={{ checked, disabled }}
        aria-checked={checked}
        aria-disabled={disabled}
        disabled={disabled}
        onPress={() => onChange(!checked)}
        style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}
      >
        <View style={{ width: 22, height: 22, borderWidth: 1, borderRadius: 4, alignItems: "center", justifyContent: "center", borderColor: checked ? colors.brand : colors.muted, backgroundColor: checked ? colors.brand : colors.surface }}>
          {checked ? <Check size={16} color="white" /> : null}
        </View>
        <Text style={{ flex: 1, color: colors.ink, fontSize: 13, lineHeight: 20 }}>
          I agree to the AnyJob Terms &amp; Conditions for this job post.
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="link"
        onPress={() => void WebBrowser.openBrowserAsync(`${API_URL}${JOB_POSTING_TERMS_PATH}`).catch(() => Alert.alert("Unable to open terms", "Please try again."))}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text style={{ color: colors.brand, textDecorationLine: "underline", fontWeight: "700" }}>Read Terms &amp; Conditions</Text>
      </Pressable>
    </View>
  );
}
