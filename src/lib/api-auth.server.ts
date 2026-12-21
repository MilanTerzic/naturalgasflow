// lovable-skill: expo-backend-api@11. A newer skill release replaces this file; extend behavior in app code.
export interface ApiAuthContext {
  userId: string | null;
  getDataAccessToken(): Promise<string | null>;
}

export class ApiAuthError extends Error {}

interface ApiAuthBinding {
  authenticateApiRequest(request: Request, allowAnonymous: boolean): Promise<ApiAuthContext | null>;
}

const authSetups = import.meta.glob<{ AUTH_SETUP: string }>("/src/integrations/auth/setup.ts", { eager: true });
const apiAuthModules = import.meta.glob<ApiAuthBinding>([
  "/src/lib/lovable-auth-api.server.ts",
  "/src/lib/supabase-auth-api.server.ts",
]);

export async function authenticateApiRequest(request: Request, allowAnonymous = false): Promise<ApiAuthContext> {
  const setup = authSetups["/src/integrations/auth/setup.ts"];
  const hasLovableBinding = Boolean(apiAuthModules["/src/lib/lovable-auth-api.server.ts"]);
  let path = "/src/lib/supabase-auth-api.server.ts";
  if (setup || hasLovableBinding) {
    if (setup?.AUTH_SETUP !== "lovable-auth") throw new Error("Unsupported or missing generated auth setup");
    path = "/src/lib/lovable-auth-api.server.ts";
  }
  const loadBinding: (() => Promise<ApiAuthBinding>) | undefined = apiAuthModules[path];
  if (!loadBinding) throw new Error(`Missing ${path}. Run the project's Expo auth skill after expo-backend-api.`);
  const binding = await loadBinding();
  const identity = await binding.authenticateApiRequest(request, allowAnonymous);
  if (!identity) throw new ApiAuthError("Sign-in required");
  return identity;
}
