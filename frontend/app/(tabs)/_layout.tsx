import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { Redirect, Tabs } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";

import { api, Order, PAYMENT_LABELS, tl } from "@/src/api";
import { useAuth } from "@/src/auth";
import { usesNativeTabs } from "@/src/navigation";
import { useTheme } from "@/src/theme";

export default function TabsLayout() {
  const { admin, loading } = useAuth();
  const { colors } = useTheme();
  const { data: stats } = useQuery({
    queryKey: ["stats"],
    queryFn: () => api<{ new: number }>("/admin/orders/stats"),
    refetchInterval: 15000,
    enabled: !!admin,
  });
  const { data: newOrders } = useQuery({
    queryKey: ["orders", "new-watch"],
    queryFn: () => api<Order[]>("/admin/orders?status=new&limit=20"),
    refetchInterval: 15000,
    refetchIntervalInBackground: true,
    enabled: !!admin,
  });
  const seen = useRef<Set<string> | null>(null);

  // In-app alert: works in Expo Go too (remote push needs a real build). Fires a local
  // notification with sound whenever a new order shows up while the app is open/backgrounded.
  useEffect(() => {
    if (!newOrders) return;
    if (seen.current === null) {
      seen.current = new Set(newOrders.map((o) => o.id));
      return;
    }
    const fresh = newOrders.filter((o) => !seen.current!.has(o.id));
    fresh.forEach((o) => seen.current!.add(o.id));
    if (!fresh.length || Platform.OS === "web") return;
    fresh.forEach((o) => {
      Notifications.scheduleNotificationAsync({
        content: {
          title: `🛎 Yeni Sipariş #${o.order_no}`,
          body: `${o.customer_name} • ${tl(o.total)} • ${PAYMENT_LABELS[o.payment_method]}`,
          sound: "siparis_alarm.wav",
          data: { action_url: `/order/${o.id}` },
        },
        trigger: Platform.OS === "android" ? { channelId: "siparis" } as any : null,
      }).catch(() => {});
    });
  }, [newOrders]);

  if (!loading && !admin) return <Redirect href="/login" />;

  const badge = stats?.new ? String(stats.new) : undefined;

  if (usesNativeTabs) {
    return (
      <NativeTabs tintColor={colors.brandPrimary}>
        <NativeTabs.Trigger name="orders">
          <NativeTabs.Trigger.Icon sf="bag.fill" />
          <NativeTabs.Trigger.Label>Siparişler</NativeTabs.Trigger.Label>
          {badge ? <NativeTabs.Trigger.Badge>{badge}</NativeTabs.Trigger.Badge> : null}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="products">
          <NativeTabs.Trigger.Icon sf="cube.box.fill" />
          <NativeTabs.Trigger.Label>Ürünler</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="qr">
          <NativeTabs.Trigger.Icon sf="qrcode" />
          <NativeTabs.Trigger.Label>QR</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="settings">
          <NativeTabs.Trigger.Icon sf="gearshape.fill" />
          <NativeTabs.Trigger.Label>Ayarlar</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brandPrimary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, ...(Platform.OS === "web" ? { height: 64 } : {}) },
        tabBarItemStyle: { alignSelf: "center" },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
      }}
    >
      <Tabs.Screen
        name="orders"
        options={{
          title: "Siparişler",
          tabBarBadge: badge,
          tabBarBadgeStyle: { backgroundColor: colors.error, color: colors.onError },
          tabBarButtonTestID: "tab-orders",
          tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "bag" : "bag-outline"} size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="products"
        options={{
          title: "Ürünler",
          tabBarButtonTestID: "tab-products",
          tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "cube" : "cube-outline"} size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="qr"
        options={{
          title: "QR",
          tabBarButtonTestID: "tab-qr",
          tabBarIcon: ({ color }) => <Ionicons name="qr-code-outline" size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Ayarlar",
          tabBarButtonTestID: "tab-settings",
          tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "settings" : "settings-outline"} size={24} color={color} />,
        }}
      />
    </Tabs>
  );
}
