import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";

/** Shown in place of the tabs while nobody is signed in on this phone. */
export function SignedOut({ loading }: { loading: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      className="flex-1 justify-center bg-background px-margin"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <Text className="text-[34px] font-bold leading-[40px] tracking-tight text-foreground">
        Natural Gas Flow
      </Text>
      <Text className="mt-stack text-[17px] leading-[22px] text-muted-foreground">
        {loading
          ? "Opening your dashboard…"
          : "The Serbian gas balance and MET nominations, with your dashboard account. Sign-in on the phone is not connected yet."}
      </Text>
    </View>
  );
}
