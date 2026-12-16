import { Redirect, Tabs } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { ActivityIndicator, Platform, View } from "react-native";

import { useAuth } from "@/src/auth";
import { Icon } from "@/src/components/ui";
import { USE_NATIVE_TABS } from "@/src/platform";
import { fonts, useTheme } from "@/src/theme";

export default function TabsLayout() {
  const { user, loading } = useAuth();
  const { colors } = useTheme();

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
        <ActivityIndicator size="large" color={colors.brandPrimary} />
      </View>
    );
  }
  if (!user) return <Redirect href="/login" />;

  if (USE_NATIVE_TABS) {
    return (
      <NativeTabs
        tintColor={colors.brandPrimary}
        iconColor={{ default: colors.muted, selected: colors.brandPrimary }}
        labelStyle={{ default: { color: colors.muted }, selected: { color: colors.brandPrimary } }}
      >
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Icon sf={{ default: "chart.pie", selected: "chart.pie.fill" }} />
          <NativeTabs.Trigger.Label>Overzicht</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="personeel">
          <NativeTabs.Trigger.Icon sf={{ default: "person.2", selected: "person.2.fill" }} />
          <NativeTabs.Trigger.Label>Personeel</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="checklijst">
          <NativeTabs.Trigger.Icon sf={{ default: "checklist", selected: "checklist" }} />
          <NativeTabs.Trigger.Label>Checklijst</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="instellingen">
          <NativeTabs.Trigger.Icon sf={{ default: "gearshape", selected: "gearshape.fill" }} />
          <NativeTabs.Trigger.Label>Instellingen</NativeTabs.Trigger.Label>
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
        tabBarStyle: {
          backgroundColor: colors.surfaceSecondary,
          borderTopColor: colors.border,
          ...(Platform.OS === "web" ? { height: 64 } : {}),
        },
        tabBarItemStyle: { alignSelf: "center" },
        tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 12 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Overzicht",
          tabBarButtonTestID: "tab-overzicht",
          tabBarAccessibilityLabel: "Overzicht",
          tabBarIcon: ({ color, size }) => <Icon name="layout-dashboard" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="personeel"
        options={{
          title: "Personeel",
          tabBarButtonTestID: "tab-personeel",
          tabBarAccessibilityLabel: "Personeel",
          tabBarIcon: ({ color, size }) => <Icon name="users" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="checklijst"
        options={{
          title: "Checklijst",
          tabBarButtonTestID: "tab-checklijst",
          tabBarAccessibilityLabel: "Checklijst",
          tabBarIcon: ({ color, size }) => <Icon name="list-checks" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="instellingen"
        options={{
          title: "Instellingen",
          tabBarButtonTestID: "tab-instellingen",
          tabBarAccessibilityLabel: "Instellingen",
          tabBarIcon: ({ color, size }) => <Icon name="settings" size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}
