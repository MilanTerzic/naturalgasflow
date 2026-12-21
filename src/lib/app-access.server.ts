// Who may use the dashboard: shared by the web sign-in and the phone app's API.
import { apiError } from "./api-route";

const DEFAULT_OWNER_EMAIL = "milan.terzic@met.com";
const AUTO_APPROVE_DOMAIN = "@met.com";

export type AccessStatus = "pending" | "approved" | "rejected" | "disabled";
export type AccessRole = "admin" | "user";

function normalizeEmail(value: string) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function ownerEmail() {
  return normalizeEmail(process.env["NATURAL_GAS_OWNER_EMAIL"] ?? DEFAULT_OWNER_EMAIL);
}

async function adminClient() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** Creates the access row on first sign-in; @met.com accounts are approved automatically. */
export async function ensureAccess(
  userId: string,
  email: string,
): Promise<{ status: AccessStatus; role: AccessRole }> {
  const admin = await adminClient();
  const normalizedEmail = normalizeEmail(email);
  const isOwner = normalizedEmail === ownerEmail();
  const isMet = normalizedEmail.endsWith(AUTO_APPROVE_DOMAIN);
  const desiredStatus: AccessStatus = isMet ? "approved" : "pending";
  const desiredRole: AccessRole = isOwner ? "admin" : "user";

  const { data: existing, error: lookupError } = await admin
    .from("app_user_access")
    .select("status,role,email")
    .eq("user_id", userId)
    .maybeSingle();
  if (lookupError) throw new Error(`user_access_lookup_failed: ${lookupError.message}`);

  if (!existing) {
    const { error } = await admin.from("app_user_access").insert({
      user_id: userId,
      email: normalizedEmail,
      status: desiredStatus,
      role: desiredRole,
      reviewed_at: desiredStatus === "approved" ? new Date().toISOString() : null,
    });
    if (error) throw new Error(`access_create_failed: ${error.message}`);
    return { status: desiredStatus, role: desiredRole };
  }

  // MET accounts remain automatically approved. The owner remains admin.
  if (
    isMet &&
    (existing.status !== "approved" ||
      existing.role !== desiredRole ||
      existing.email !== normalizedEmail)
  ) {
    const { error } = await admin
      .from("app_user_access")
      .update({
        email: normalizedEmail,
        status: "approved",
        role: desiredRole,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId);
    if (error) throw new Error(`access_auto_approve_failed: ${error.message}`);
    return { status: "approved", role: desiredRole };
  }

  return {
    status: String(existing.status ?? "pending") as AccessStatus,
    role: existing.role === "admin" ? "admin" : "user",
  };
}

/** The phone caller's access, from the verified user ID of its token. */
export async function phoneAccess(userId: string) {
  const admin = await adminClient();
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const email = data.user?.email;
  if (error || !email) throw apiError(401, "Sign-in required");
  const access = await ensureAccess(userId, email);
  return { admin, userId, email: normalizeEmail(email), ...access };
}

/** As phoneAccess, but answers 403 unless the account is approved. */
export async function approvedPhoneUser(userId: string) {
  const access = await phoneAccess(userId);
  if (access.status !== "approved") throw apiError(403, "Account not approved");
  return access;
}
