import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { Flame, LogOut } from "lucide-react";
import { FlowTape } from "@/components/dashboard/FlowTape";
import { FlowUnitToggle } from "@/components/dashboard/FlowUnitToggle";
import { DataHealthPill } from "@/components/health/DataHealthPill";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { ThemeToggle } from "@/components/dashboard/ThemeToggle";
import { DashboardProvider } from "@/state/dashboard-context";
import { cn } from "@/lib/utils";
import { hasAppSession, signOut } from "@/lib/auth";

export const Route = createFileRoute("/_dash")({
  ssr: false,
  beforeLoad: async () => {
    if (!(await hasAppSession())) {
      throw redirect({ to: "/login" });
    }
  },
  component: DashLayout,
});

const TABS = [
  { to: "/balance", label: "Gas Balance" },
  { to: "/region", label: "Balkan Map" },
  { to: "/capacity", label: "Capacity Bookings" },
  { to: "/srbijagas", label: "Srbijagas Full Supply" },
  { to: "/storage", label: "Gas Storage" },
  { to: "/arbitrage", label: "HU ↔ BG Arbitrage" },
  { to: "/origination", label: "Origination pricing" },
  { to: "/model", label: "Model & Assumptions" },
  { to: "/health", label: "Data health" },
  { to: "/academy", label: "Gas Academy" },
] as const;

function DashLayout() {
  const router = useRouter();
  const navigate = useNavigate();

  const logout = async () => {
    await signOut();
    await navigate({ to: "/login", replace: true });
  };
  const pathname = router.state.location.pathname.replace(/\/$/, "") || "/";
  const showSidebar = pathname === "/balance";

  return (
    <DashboardProvider>
      <div className="min-h-screen bg-background">
        <header className="sticky top-0 z-40 border-b pt-[env(safe-area-inset-top)] bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/90">
          <div className="flex flex-col gap-2 px-3 py-2 sm:gap-3 sm:px-4 sm:py-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-primary/10 text-primary">
                <Flame className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
                  Serbia Gas Balance & Capacity Dashboard
                </h1>
                <p className="mt-0.5 hidden text-xs leading-relaxed text-muted-foreground sm:block">
                  Natural gas flows, demand forecast and cross-border capacity bookings.
                </p>
              </div>
            </div>
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 sm:flex-nowrap">
              <nav
                aria-label="Dashboard sections"
                className="order-last -mx-1 flex min-w-0 basis-full items-center gap-1 overflow-x-auto px-1 pb-1 sm:order-none sm:flex-1 sm:basis-auto"
              >
                {TABS.map((t) => (
                  <Link
                    key={t.to}
                    to={t.to}
                    className={cn(
                      "inline-flex h-9 shrink-0 items-center rounded-md border-b-2 border-transparent px-3 text-sm font-medium transition-colors",
                      "text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    )}
                    activeProps={{
                      className:
                        "bg-primary/10 text-primary border-primary hover:bg-primary/10 hover:text-primary",
                    }}
                  >
                    {t.label}
                  </Link>
                ))}
              </nav>
              <DataHealthPill />
              <FlowUnitToggle />
              <ThemeToggle />
              <button
                type="button"
                onClick={logout}
                aria-label="Sign out"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          </div>
          <FlowTape />
        </header>
        <div className="flex flex-col lg:flex-row">
          {showSidebar && <Sidebar />}
          <main className="min-w-0 flex-1 space-y-4 p-3 sm:p-4 lg:p-5">
            <Outlet />
          </main>
        </div>
      </div>
    </DashboardProvider>
  );
}
