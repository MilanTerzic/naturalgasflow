import { Tabs } from "expo-router/js-tabs";
import { SymbolView } from "expo-symbols";

import { FloatingTabBar } from "@/components/floating-tab-bar";
import { SignedOut } from "@/components/signed-out";
import { useSession } from "@/lib/session";
import { tabs } from "@/lib/tabs";
import { useThemeColors } from "@/lib/theme";

export default function TabsLayout() {
  const colors = useThemeColors();
  const session = useSession();
  if (session.status !== "signedIn") return <SignedOut loading={session.status === "loading"} />;

  return (
    <Tabs
      screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary }}
      tabBar={(props) => <FloatingTabBar {...props} />}
    >
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ color, size }) => (
              <SymbolView name={{ web: tab.web }} tintColor={color} size={size} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
