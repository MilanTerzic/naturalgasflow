import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { SegmentedControl } from "@/components/native";
import { LoadFailed, NotApproved, RowsSkeleton } from "@/components/screen-states";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import {
  ApiError,
  listNominations,
  removeNomination,
  saveNomination,
  type ListNominationsOutput,
} from "@/lib/api.gen";
import { addDays, belgradeToday, longDay, mwh, parseAmount } from "@/lib/format";
import { readable } from "@/lib/layout";
import { space, useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Nomination = ListNominationsOutput["nominations"][number];
type LoadState = "loading" | "ready" | "failed" | "notApproved";
type Target = "tomorrow" | "today";

const PAST_DAYS = 10;
const MAX_MWH = 1_000_000;

export default function NominationsScreen() {
  const insets = useSafeAreaInsets();
  const clearance = useTabBarClearance();
  const colors = useThemeColors();
  const toast = useToast();
  const today = useMemo(belgradeToday, []);
  const tomorrow = addDays(today, 1);

  const [rows, setRows] = useState<Nomination[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [target, setTarget] = useState<Target>("tomorrow");
  const [drafts, setDrafts] = useState<Record<Target, string>>({ tomorrow: "", today: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const gasDay = target === "tomorrow" ? tomorrow : today;
  const saved = rows.find((row) => row.gasDay === gasDay);

  const load = useCallback(async () => {
    try {
      const result = await listNominations({ from: addDays(today, -PAST_DAYS), to: tomorrow });
      setRows(result.nominations);
      setState("ready");
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) setState("notApproved");
      else setState((previous) => (previous === "ready" ? "ready" : "failed"));
    }
  }, [today, tomorrow]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    const amount = parseAmount(drafts[target]);
    if (amount === null) {
      setProblem("Enter the nomination as a number in MWh per day.");
      return;
    }
    if (amount > MAX_MWH) {
      setProblem("A nomination can be at most 1,000,000 MWh per day.");
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const result = await saveNomination({ gasDay, nominatedMwh: amount });
      setRows((current) => [...current.filter((row) => row.gasDay !== result.gasDay), result]);
      setDrafts((current) => ({ ...current, [target]: "" }));
      toast.show({ message: `Saved ${mwh(result.nominatedMwh)} MWh for ${longDay(result.gasDay)}` });
    } catch {
      setProblem("The nomination was not saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!saved) return;
    setBusy(true);
    try {
      await removeNomination({ gasDay });
      setRows((current) => current.filter((row) => row.gasDay !== gasDay));
      toast.show({
        message: `Removed the nomination for ${longDay(gasDay)}`,
        action: {
          label: "Undo",
          onPress: () => {
            void saveNomination({ gasDay: saved.gasDay, nominatedMwh: saved.nominatedMwh }).then(
              (restored) =>
                setRows((current) => [...current.filter((row) => row.gasDay !== restored.gasDay), restored]),
              () => setProblem("The nomination could not be restored. Enter it again."),
            );
          },
        },
      });
    } catch {
      setProblem("The nomination was not removed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const ordered = [...rows].sort((a, b) => b.gasDay.localeCompare(a.gasDay));

  const header = (
    <View>
      <Text className="text-[34px] font-bold leading-[40px] tracking-tight text-foreground">MET nominations</Text>
      <Text className="mt-inline text-[15px] leading-[20px] text-muted-foreground">Hungary → Serbia, MWh per day</Text>

      {state === "loading" ? (
        <View className="mt-group">
          <RowsSkeleton rows={4} />
        </View>
      ) : state === "failed" ? (
        <View className="mt-group">
          <LoadFailed
            message="The nominations could not be loaded."
            onRetry={() => {
              setState("loading");
              void load();
            }}
          />
        </View>
      ) : state === "notApproved" ? (
        <View className="mt-group">
          <NotApproved />
        </View>
      ) : (
        <View className="mt-group gap-item">
          <SegmentedControl
            options={[
              { value: "tomorrow", label: "Tomorrow" },
              { value: "today", label: "Today" },
            ]}
            value={target}
            onChange={(value) => {
              setTarget(value);
              setProblem(null);
            }}
          />
          <Text className="text-[15px] leading-[20px] text-muted-foreground">
            {longDay(gasDay)}
            {saved ? `: ${mwh(saved.nominatedMwh)} MWh saved` : ": nothing saved, MET counts as 0"}
          </Text>
          <Input
            value={drafts[target]}
            onChangeText={(text) => setDrafts((current) => ({ ...current, [target]: text }))}
            placeholder={saved ? mwh(saved.nominatedMwh) : "MWh per day"}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={save}
            accessibilityLabel={`MET nomination for ${longDay(gasDay)} in megawatt hours per day`}
            className="text-[17px]"
          />
          {problem ? <Text className="text-[15px] leading-[20px] text-destructive">{problem}</Text> : null}
          <Button onPress={save} disabled={busy} className={cn("min-h-[52px]", busy && "opacity-60")}>
            {saved ? "Update nomination" : "Save nomination"}
          </Button>
          {saved ? (
            <Button variant="ghost" onPress={remove} disabled={busy}>
              Remove nomination
            </Button>
          ) : null}
          <Text className="mt-group text-[22px] font-bold leading-[28px] text-foreground">Saved</Text>
        </View>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="bg-background"
    >
      <FlatList
        data={state === "ready" ? ordered : []}
        keyExtractor={(row) => row.gasDay}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[
          readable,
          {
            paddingHorizontal: space.margin,
            paddingTop: (Platform.OS === "ios" ? 0 : insets.top) + space.inset,
            paddingBottom: clearance + space.group,
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={header}
        ListEmptyComponent={
          state === "ready" ? (
            <Text className="mt-item text-[17px] leading-[22px] text-muted-foreground">
              No nominations saved for the last {PAST_DAYS} days.
            </Text>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <View
            className={cn(
              "min-h-[52px] flex-row items-center justify-between gap-item py-stack",
              index < ordered.length - 1 && "border-b-hairline border-border",
            )}
          >
            <View className="flex-1">
              <Text className="text-[17px] leading-[22px] text-foreground">
                {item.gasDay === tomorrow ? "Tomorrow" : item.gasDay === today ? "Today" : longDay(item.gasDay)}
              </Text>
              <Text className="text-[13px] leading-[18px] text-muted-foreground">{item.updatedByEmail}</Text>
            </View>
            <View className="flex-row items-baseline gap-inline">
              <Text
                style={{ fontVariant: ["tabular-nums"] }}
                className="text-[17px] font-semibold leading-[22px] text-foreground"
              >
                {mwh(item.nominatedMwh)}
              </Text>
              <Text className="text-[13px] leading-[18px] text-muted-foreground">MWh</Text>
            </View>
          </View>
        )}
      />
    </KeyboardAvoidingView>
  );
}
