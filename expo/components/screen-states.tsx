import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";

/** Placeholder rows in the shape of a list while it loads. */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <View className="gap-item" accessibilityLabel="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} className="min-h-[44px] rounded-control bg-muted" />
      ))}
    </View>
  );
}

export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View className="gap-item">
      <Text className="text-[17px] leading-[22px] text-foreground">{message}</Text>
      <Button variant="tinted" onPress={onRetry}>
        Try again
      </Button>
    </View>
  );
}

export function NotApproved() {
  return (
    <Text className="text-[17px] leading-[22px] text-foreground">
      Your account is waiting for approval. Ask the dashboard owner to approve it, then pull down to refresh.
    </Text>
  );
}
