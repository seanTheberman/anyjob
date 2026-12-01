import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import React, { useEffect } from "react";
import { Platform } from "react-native";

import { api, jsonBody } from "@/lib/api";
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
