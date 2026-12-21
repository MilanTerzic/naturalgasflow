// lovable-skill: expo-backend-api@11. A newer skill release replaces this file; extend behavior in app code.
import { createFileRoute } from "@tanstack/react-router";

// A whole number, bumped together with API_VERSION in <app>/lib/lovable-api-version.ts on an incompatible route change.
const API_VERSION = "1";

// The minimum app versions from src/lib/lovable-api-floor.json, in the format the skill's section 2 defines: "*"
// for every platform, "ios" and "android" for one. Vite resolves the glob at build time, so a project without
// the file builds with no minimum. Only the numeric version parts compare, never the build number.
type PlatformFloor = { min?: unknown; updateAvailable?: unknown };
const floorFiles = import.meta.glob<Record<string, PlatformFloor>>("../../../lib/lovable-api-floor.json", {
  eager: true,
  import: "default",
});
const FLOORS: Record<string, PlatformFloor> = Object.values(floorFiles)[0] ?? {};
const NO_MINIMUM = "0.0.0";

// Quick view calls this route from another origin. Methods list only GET because
// this route answers GET alone; a write route lists its own methods plus OPTIONS.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, API-Version, App-Version, App-Platform, App-Env",
};

// One to three dot-separated integers, missing parts as 0; a build (+7) or prerelease (-beta) suffix
// is dropped first. Anything else, a non-string floor entry included, has no order and parses as null.
function parseVersion(value: unknown): number[] | null {
  if (typeof value !== "string") return null;
  const core = value.split(/[+-]/)[0] ?? "";
  if (!/^\d+(\.\d+){0,2}$/.test(core)) return null;
  const parts = core.split(".").map(Number);
  while (parts.length < 3) parts.push(0);
  return parts;
}

function isOlder(version: number[], minimum: number[]): boolean {
  for (let i = 0; i < 3; i++) {
    const x = version[i] ?? 0;
    const y = minimum[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

// The higher of the "*" entry and a platform's. A value without order is skipped: the publish build refuses
// one before it ships (scripts/api-contract.ts), so the route never cuts builds off over a typo.
function higher(a: unknown, b: unknown): string | undefined {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left) return right ? String(b) : undefined;
  if (!right) return String(a);
  return isOlder(left, right) ? String(b) : String(a);
}

type Decision = { allowed: boolean; updateAvailable: boolean; minimumAppVersion: string };

// Only the minimum app version blocks: API-Version never does, and a build whose App-Version has no order is exempt.
function decide(request: Request): Decision {
  const decision: Decision = { allowed: true, updateAvailable: false, minimumAppVersion: NO_MINIMUM };
  const appVersion = parseVersion(request.headers.get("App-Version"));
  if (!appVersion) return decision;
  const platform = request.headers.get("App-Platform")?.trim().toLowerCase();
  const every = FLOORS["*"];
  const floor = platform ? FLOORS[platform] : undefined;
  const minimum = higher(every?.min, floor?.min);
  decision.minimumAppVersion = minimum ?? NO_MINIMUM;
  const parsedMinimum = parseVersion(minimum);
  if (parsedMinimum && isOlder(appVersion, parsedMinimum)) return { ...decision, allowed: false };
  const soft = parseVersion(higher(every?.updateAvailable, floor?.updateAvailable));
  decision.updateAvailable = soft !== null && isOlder(appVersion, soft);
  return decision;
}

export const Route = createFileRoute("/api/public/version")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      GET: async ({ request }) => {
        const decision = decide(request);
        return decision.allowed
          ? Response.json({ allowed: true, updateAvailable: decision.updateAvailable }, { headers: corsHeaders })
          : Response.json(
              { allowed: false, minimumAppVersion: decision.minimumAppVersion, apiVersion: API_VERSION },
              { status: 426, headers: corsHeaders },
            );
      },
    },
  },
});
