import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import React, { useEffect, useRef } from "react";
import { Platform } from "react-native";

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
  const { session } = useAuth();
  const handledResponses = useRef(new Set<string>());

  useEffect(() => {
    if (Platform.OS === "web") return;
    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const identifier = response.notification.request.identifier;
      if (handledResponses.current.has(identifier)) return;
      handledResponses.current.add(identifier);
      void openNotificationDestination(response.notification.request.content.data?.actionUrl);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    void Notifications.getLastNotificationResponseAsync().then(handleResponse);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!session || Platform.OS === "web" || !Device.isDevice) return;
    let cancelled = false;
    void (async () => {
      try {
        const current = await Notifications.getPermissionsAsync();
        const permission = current.status === "granted" ? current : await Notifications.requestPermissionsAsync();
        if (permission.status !== "granted" || cancelled) return;
        const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
        if (!projectId) return;
        const token = await Notifications.getExpoPushTokenAsync({ projectId });
        if (cancelled) return;
        await api("/api/mobile/push-token", {
          method: "POST",
          ...jsonBody({ token: token.data, platform: Platform.OS, deviceName: Device.deviceName || null }),
        });
      } catch (error) {
        console.warn("Push registration skipped:", error);
      }
    })();
    return () => { cancelled = true; };
  }, [session]);

  return <>{children}</>;
}
