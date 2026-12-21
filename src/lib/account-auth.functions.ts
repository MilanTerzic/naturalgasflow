import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";

function normalizeEmail(value: string) {
  return String(value ?? "").trim().toLowerCase();
}

function publicAuthClient() {
  // Lovable exposes the browser-safe Supabase values as VITE_* variables.
  // Accept the non-Vite aliases when present, but do not require duplicate values.
  const url =
    process.env.SUPABASE_URL ??
    process.env.VITE_SUPABASE_URL ??
    import.meta.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      "Supabase authentication is not configured. Connect Supabase in Lovable Cloud so VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are available.",
    );
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

async function adminClient() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function ensureAccess(userId: string, email: string) {
  const access = await import("./app-access.server");
  return access.ensureAccess(userId, email);
}

async function establishSession(userId: string, email: string) {
  const access = await ensureAccess(userId, email);
  if (access.status !== "approved") {
    return { ok: false as const, reason: access.status, email };
  }

  const now = new Date().toISOString();
  const { useAppSession } = await import("./auth-session.server");
  const session = await useAppSession();
  await session.update({
    authenticated: true,
    signedInAt: now,
    validatedAt: now,
    userId,
    email,
    role: access.role,
  });

  const admin = await adminClient();
  await admin
    .from("app_user_access")
    .update({ last_login_at: now, updated_at: now })
    .eq("user_id", userId);

  return { ok: true as const, email, role: access.role };
}

export const signUpAccount = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string; password: string; redirectTo?: string }) => ({
    email: normalizeEmail(data?.email),
    password: String(data?.password ?? ""),
    redirectTo: String(data?.redirectTo ?? ""),
  }))
  .handler(async ({ data }) => {
    if (!data.email || !data.password) {
      return { ok: false as const, reason: "invalid_input" as const };
    }
    if (data.password.length < 8) {
      return { ok: false as const, reason: "weak_password" as const };
    }

    const auth = publicAuthClient();
    const { data: result, error } = await auth.auth.signUp({
      email: data.email,
      password: data.password,
      options: data.redirectTo ? { emailRedirectTo: data.redirectTo } : undefined,
    });
    if (error) {
      return { ok: false as const, reason: "provider_error" as const, message: error.message };
    }
    if (!result.user?.id || !result.user.email) {
      return {
        ok: false as const,
        reason: "provider_error" as const,
        message: "Supabase did not create the account.",
      };
    }

    const access = await ensureAccess(result.user.id, result.user.email);
    return {
      ok: true as const,
      status: access.status,
      email: normalizeEmail(result.user.email),
      autoApproved: access.status === "approved",
      emailConfirmed: Boolean(result.user.email_confirmed_at ?? result.user.confirmed_at),
    };
  });

export const signInAccount = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string; password: string }) => ({
    email: normalizeEmail(data?.email),
    password: String(data?.password ?? ""),
  }))
  .handler(async ({ data }) => {
    if (!data.email || !data.password) {
      return { ok: false as const, reason: "invalid_credentials" as const };
    }

    const auth = publicAuthClient();
    const { data: result, error } = await auth.auth.signInWithPassword({
      email: data.email,
      password: data.password,
    });
    if (error || !result.user?.id || !result.user.email) {
      return {
        ok: false as const,
        reason: "invalid_credentials" as const,
        message: error?.message ?? "Invalid email or password.",
      };
    }

    return establishSession(result.user.id, normalizeEmail(result.user.email));
  });
