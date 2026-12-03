import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import React, { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";

import { api, jsonBody } from "@/lib/api";
import { openNotificationDestination } from "@/lib/notification-links";
import { useAuth } from "@/providers/auth-provider";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export function PushNotificationProvider({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  const handledResponses = useRef(new Set<string>());

  useEffect(() => {
    if (Platform.OS === "web" || loading || !session) return;
    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const identifier = response.notification.request.identifier;
      if (handledResponses.current.has(identifier)) return;
      handledResponses.current.add(identifier);
      void openNotificationDestination(response.notification.request.content.data?.actionUrl)
        .then(() => Notifications.clearLastNotificationResponseAsync())
        .catch(error => { handledResponses.current.delete(identifier); console.warn("Notification could not be opened:", error); });
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    void Notifications.getLastNotificationResponseAsync().then(handleResponse).catch(error => console.warn("Notification recovery failed:", error));
    return () => subscription.remove();
  }, [loading, session?.user.id]);

  useEffect(() => {
    if (!session || Platform.OS === "web" || !Device.isDevice) return;
    let cancelled = false;
    let registering = false;
    const register = async () => {
      if (registering || cancelled) return;
      registering = true;
      try {
        // Android 13 permission prompts require a notification channel first.
        if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("default", {
          name: "AnyJob updates", importance: Notifications.AndroidImportance.DEFAULT,
        });
        const current = await Notifications.getPermissionsAsync();
        const permission = current.status === "granted" ? current : await Notifications.requestPermissionsAsync();
        if (permission.status !== "granted" || cancelled) return;
        const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
        if (!projectId) return;
        const token = await Notifications.getExpoPushTokenAsync({ projectId });
        if (cancelled) return;
        await api("/api/mobile/push-token", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
          ...jsonBody({ token: token.data, platform: Platform.OS, deviceName: Device.deviceName || null }),
        });
      } catch (error) {
        console.warn("Push registration skipped:", error);
      } finally { registering = false; }
    };
    void register();
    const resume = AppState.addEventListener("change", state => { if (state === "active") void register(); });
    const changedToken = Notifications.addPushTokenListener(() => { void register(); });
    return () => { cancelled = true; resume.remove(); changedToken.remove(); };
  }, [session]);

  return <>{children}</>;
}
