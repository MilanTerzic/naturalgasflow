// The app's tabs, defined once for the phone tab bar and the preview's.
export const tabs = [
  {
    name: "index",
    title: "Balance",
    sf: { default: "chart.bar", selected: "chart.bar.fill" },
    md: "bar_chart",
    web: "bar_chart",
  },
  {
    name: "nominations",
    title: "Nominations",
    sf: { default: "square.and.pencil", selected: "square.and.pencil" },
    md: "edit_note",
    web: "edit_note",
  },
] as const;
