import { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { LoadFailed, NotApproved, RowsSkeleton } from "@/components/screen-states";
import { Text } from "@/components/ui/Text";
import { ApiError, getBalance, type GetBalanceOutput } from "@/lib/api.gen";
import { dayOfMonth, longDay, mcm, signedMcm, weekdayLetter } from "@/lib/format";
import { readable } from "@/lib/layout";
import { space, useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Day = GetBalanceOutput["days"][number];
type LoadState = "loading" | "ready" | "failed" | "notApproved";

const DAY_WIDTH = 44;
const BAR_HEIGHT = 96;

function useBalance() {
  const [data, setData] = useState<GetBalanceOutput | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (savedFirst: boolean) => {
    const fail = (error: unknown) => {
      if (error instanceof ApiError && error.status === 403) setState("notApproved");
      else setState((previous) => (previous === "ready" ? "ready" : "failed"));
    };
    if (savedFirst) {
      // Saved observations answer at once; the full refresh below fills the days still missing.
      try {
        const saved = await getBalance({ savedOnly: true });
        if (saved.days.length > 0) {
          setData(saved);
          setState("ready");
        }
      } catch (error) {
        fail(error);
        return;
      }
    }
    try {
      setData(await getBalance());
      setState("ready");
    } catch (error) {
      fail(error);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(false);
    setRefreshing(false);
  }, [load]);

  const retry = useCallback(() => {
    setState("loading");
    void load(true);
  }, [load]);

  return { data, state, refreshing, refresh, retry };
}

function DayStrip({
  days,
  today,
  selected,
  onSelect,
}: {
  days: Day[];
  today: string;
  selected: string;
  onSelect: (date: string) => void;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const placed = useRef(false);
  const peak = Math.max(1, ...days.map((day) => Math.max(day.supplyMcm ?? 0, day.demandMcm ?? 0)));
  const todayIndex = Math.max(0, days.findIndex((day) => day.date === today));

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: space.margin }}
      onLayout={(event) => {
        if (placed.current) return;
        placed.current = true;
        // Open with today two thirds of the way across, the forecast days running off the right edge.
        const width = event.nativeEvent.layout.width;
        scroll.current?.scrollTo({
          x: Math.max(0, todayIndex * DAY_WIDTH + space.margin - width * 0.66),
          animated: false,
        });
      }}
    >
      {days.map((day) => {
        const isSelected = day.date === selected;
        const isToday = day.date === today;
        const supply = day.supplyMcm === null ? 0 : (day.supplyMcm / peak) * BAR_HEIGHT;
        const demand = day.demandMcm === null ? 0 : (day.demandMcm / peak) * BAR_HEIGHT;
        return (
          <Pressable
            key={day.date}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={`${longDay(day.date)}. Supply ${mcm(day.supplyMcm)}, demand ${mcm(day.demandMcm)} mcm per day`}
            onPress={() => onSelect(day.date)}
            style={{ width: DAY_WIDTH }}
            className="items-center active:opacity-70"
          >
            <View style={{ height: BAR_HEIGHT }} className="w-full flex-row items-end justify-center gap-[2px]">
              <View
                style={{ height: Math.max(2, supply) }}
                className={cn(
                  "w-[14px] rounded-t-[4px]",
                  day.supplyMcm === null ? "bg-transparent" : isSelected ? "bg-primary" : "bg-primary/40",
                )}
              />
              <View
                style={{ height: Math.max(2, demand) }}
                className={cn(
                  "w-[14px] rounded-t-[4px]",
                  day.demandMcm === null ? "bg-transparent" : isSelected ? "bg-foreground" : "bg-foreground/25",
                )}
              />
            </View>
            <Text
              className={cn(
                "mt-stack text-[13px] leading-[18px]",
                isSelected ? "font-semibold text-foreground" : "text-muted-foreground",
              )}
            >
              {weekdayLetter(day.date)}
            </Text>
            <Text
              style={{ fontVariant: ["tabular-nums"] }}
              className={cn(
                "text-[13px] leading-[18px]",
                isSelected ? "font-semibold text-foreground" : "text-muted-foreground",
                isToday && !isSelected && "text-primary",
              )}
            >
              {dayOfMonth(day.date)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function Row({ label, value, unit, last }: { label: string; value: string; unit: string; last?: boolean }) {
  return (
    <View
      className={cn(
        "min-h-[44px] flex-row items-center justify-between gap-item py-stack",
        !last && "border-b-hairline border-border",
      )}
    >
      <Text className="flex-1 text-[17px] leading-[22px] text-foreground">{label}</Text>
      <View className="flex-row items-baseline gap-inline">
        <Text style={{ fontVariant: ["tabular-nums"] }} className="text-[17px] font-semibold leading-[22px] text-foreground">
          {value}
        </Text>
        <Text className="text-[13px] leading-[18px] text-muted-foreground">{unit}</Text>
      </View>
    </View>
  );
}

function headline(day: Day): { label: string; figure: string; note: string } {
  if (day.balanceMcm !== null) {
    const label = day.balanceMcm >= 0 ? "Surplus" : "Deficit";
    return {
      label,
      figure: signedMcm(day.balanceMcm),
      note: day.provisional ? "Supply still provisional for this day" : "Supply minus demand",
    };
  }
  if (day.demandMcm !== null) {
    return { label: "Expected demand", figure: day.demandMcm.toFixed(2), note: "No supply published for this day yet" };
  }
  return { label: "No data", figure: "n/a", note: "Supply and temperature are missing for this day" };
}

export default function BalanceScreen() {
  const insets = useSafeAreaInsets();
  const clearance = useTabBarClearance();
  const colors = useThemeColors();
  const { data, state, refreshing, refresh, retry } = useBalance();
  const [picked, setPicked] = useState<string | null>(null);

  const days = data?.days ?? [];
  const selectedDate = picked ?? data?.today ?? "";
  const day = days.find((entry) => entry.date === selectedDate) ?? days.find((entry) => entry.date === data?.today);
  const top = headline(
    day ?? {
      date: "",
      isForecast: false,
      provisional: false,
      temperatureC: null,
      demandMcm: null,
      supplyMcm: null,
      hungaryMcm: null,
      bulgariaMcm: null,
      domesticMcm: null,
      balanceMcm: null,
    },
  );

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        paddingTop: (Platform.OS === "ios" ? 0 : insets.top) + space.inset,
        paddingBottom: clearance + space.group,
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
    >
      <View style={readable} className="px-margin">
        <Text className="text-[34px] font-bold leading-[40px] tracking-tight text-foreground">Gas balance</Text>
        <Text className="mt-inline text-[15px] leading-[20px] text-muted-foreground">
          {day ? `${longDay(day.date)}${day.date === data?.today ? " · today" : ""}` : "Serbia, mcm per day"}
        </Text>
      </View>

      {state === "loading" ? (
        <View style={readable} className="mt-group px-margin">
          <View className="mb-group h-[120px] rounded-card bg-muted" />
          <RowsSkeleton />
        </View>
      ) : state === "failed" ? (
        <View style={readable} className="mt-group px-margin">
          <LoadFailed message="The gas balance could not be loaded." onRetry={retry} />
        </View>
      ) : state === "notApproved" ? (
        <View style={readable} className="mt-group px-margin">
          <NotApproved />
        </View>
      ) : day ? (
        <>
          <View style={readable} className="mt-group px-margin">
            <Text className="text-[15px] leading-[20px] text-muted-foreground">{top.label}</Text>
            <View className="flex-row items-baseline gap-stack">
              <Text
                style={{ fontVariant: ["tabular-nums"], fontSize: 64, lineHeight: 76 }}
                className="font-bold tracking-tight text-foreground"
              >
                {top.figure}
              </Text>
              <Text className="text-[17px] leading-[22px] text-muted-foreground">mcm/d</Text>
            </View>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">{top.note}</Text>
          </View>

          <View className="mt-group">
            <DayStrip days={days} today={data?.today ?? ""} selected={day.date} onSelect={setPicked} />
          </View>
          <View style={readable} className="mt-item flex-row gap-inset px-margin">
            <View className="flex-row items-center gap-inline">
              <View className="h-[10px] w-[10px] rounded-[3px] bg-primary" />
              <Text className="text-[13px] leading-[18px] text-muted-foreground">Supply</Text>
            </View>
            <View className="flex-row items-center gap-inline">
              <View className="h-[10px] w-[10px] rounded-[3px] bg-foreground" />
              <Text className="text-[13px] leading-[18px] text-muted-foreground">Demand</Text>
            </View>
          </View>

          <View style={readable} className="mt-group px-margin">
            <Row label="Supply" value={mcm(day.supplyMcm)} unit="mcm/d" />
            <Row label="Demand" value={mcm(day.demandMcm)} unit="mcm/d" />
            <Row
              label="Belgrade temperature"
              value={day.temperatureC === null ? "n/a" : day.temperatureC.toFixed(1)}
              unit="°C"
              last
            />
          </View>

          <View style={readable} className="mt-group px-margin">
            <Text className="mb-item text-[22px] font-bold leading-[28px] text-foreground">Supply by route</Text>
            <Row label="Hungary entry" value={mcm(day.hungaryMcm)} unit="mcm/d" />
            <Row label="Bulgaria, after Bosnia" value={mcm(day.bulgariaMcm)} unit="mcm/d" />
            <Row label="Domestic production" value={mcm(day.domesticMcm)} unit="mcm/d" last />
          </View>

          {data && data.warnings.length > 0 ? (
            <View style={readable} className="mt-group px-margin">
              <Text className="mb-item text-[22px] font-bold leading-[28px] text-foreground">Data notes</Text>
              {data.warnings.slice(0, 3).map((warning) => (
                <Text key={warning} className="mb-stack text-[13px] leading-[18px] text-muted-foreground">
                  {warning}
                </Text>
              ))}
            </View>
          ) : null}
        </>
      ) : (
        <View style={readable} className="mt-group px-margin">
          <LoadFailed message="No gas days came back. Pull down or try again." onRetry={retry} />
        </View>
      )}
    </ScrollView>
  );
}
