import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

const VALID_ROLES = ["admin", "staff", "family_viewer"] as const;
type AppRole = (typeof VALID_ROLES)[number];

const DEFAULT_PASSWORDS: Record<AppRole, string> = {
  admin: "MStore123",
  staff: "MStore456",
  family_viewer: "MStore789",
};

function isValidRole(value: unknown): value is AppRole {
  return typeof value === "string" && (VALID_ROLES as readonly string[]).includes(value);
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "cache-control": "no-store" },
  });
}

function jsonError(status: number, message: string): Response {
  return jsonResponse(status, { error: message });
}

async function getAdminUserIds(): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("user_id")
    .eq("role", "admin");
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.user_id));
}

async function clearUserCreatedByReferences(userId: string): Promise<void> {
  const tables = [
    "sales",
    "expenses",
    "inventory_transactions",
    "profit_distributions",
    "rebates",
  ] as const;

  for (const table of tables) {
    await supabaseAdmin.from(table).update({ created_by: null }).eq("created_by", userId);
  }
}

async function replaceUserRole(userId: string, role: AppRole): Promise<string | null> {
  const { error: delErr } = await supabaseAdmin.from("user_roles").delete().eq("user_id", userId);
  if (delErr) return delErr.message;

  const { error: insErr } = await supabaseAdmin.from("user_roles").insert({ user_id: userId, role });
  if (insErr) return insErr.message;

  return null;
}

export async function handleManageUsers(request: Request): Promise<Response> {
  try {
    const supabaseUrl = process.env["SUPABASE_URL"];
    const publishableKey =
      process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_ANON_KEY"];
    const serviceRoleKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];

    if (!supabaseUrl || !publishableKey || !serviceRoleKey) {
      return jsonError(503, "Server user management is not configured");
    }

    const authHeader = request.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return jsonError(401, "Missing authorization header");
    }

    const token = authHeader.slice("Bearer ".length).trim();
    const { data: callerData, error: callerErr } = await supabaseAdmin.auth.getUser(token);
    if (callerErr || !callerData.user) {
      return jsonError(401, "Unauthorized");
    }

    const caller = callerData.user;
    const body = (await request.json()) as Record<string, unknown>;
    const action = body["action"];

    if (action === "change_password") {
      const currentPassword = body["current_password"];
      const newPassword = body["new_password"];
      if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !currentPassword || !newPassword) {
        return jsonError(400, "current_password and new_password are required");
      }
      if (newPassword.length < 6) {
        return jsonError(400, "New password must be at least 6 characters");
      }

      const verifyClient = createClient<Database>(supabaseUrl, publishableKey, {
        auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
      });
      const { error: verifyErr } = await verifyClient.auth.signInWithPassword({
        email: caller.email!,
        password: currentPassword,
      });
      if (verifyErr) {
        return jsonError(400, "Current password is incorrect");
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(caller.id, {
        password: newPassword,
        user_metadata: {
          ...(caller.user_metadata ?? {}),
          must_change_password: false,
        },
      });
      if (updateErr) {
        return jsonError(500, updateErr.message);
      }

      return jsonResponse(200, { changed: true });
    }

    const { data: callerRoles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id);

    const isAdmin = (callerRoles ?? []).some((r) => r.role === "admin");
    if (!isAdmin) {
      return jsonError(403, "Only admins can manage users");
    }

    if (action === "list") {
      const { data: usersData, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
        perPage: 1000,
      });
      if (listErr) return jsonError(500, listErr.message);

      const { data: profiles } = await supabaseAdmin.from("profiles").select("*");
      const { data: roles } = await supabaseAdmin.from("user_roles").select("*");

      const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));
      const roleMap = new Map<string, AppRole>();
      for (const r of roles ?? []) {
        roleMap.set(r.user_id, r.role);
      }

      const result = (usersData.users ?? []).map((u) => ({
        id: u.id,
        email: u.email ?? "",
        full_name: profileMap.get(u.id)?.full_name ?? (u.user_metadata?.["full_name"] as string | undefined) ?? "",
        role: roleMap.get(u.id) ?? "family_viewer",
        created_at: u.created_at,
        must_change_password: Boolean(u.user_metadata?.["must_change_password"]),
      }));

      return jsonResponse(200, { users: result });
    }

    if (action === "create") {
      const email = typeof body["email"] === "string" ? body["email"].trim() : "";
      const rawPassword = typeof body["password"] === "string" ? body["password"] : "";
      const fullName = typeof body["full_name"] === "string" ? body["full_name"].trim() : "";
      const role = body["role"];

      if (!email || !role) {
        return jsonError(400, "email and role are required");
      }
      if (!isValidRole(role)) {
        return jsonError(400, "Invalid role");
      }
      const password = rawPassword.trim() || DEFAULT_PASSWORDS[role];
      if (password.length < 6) {
        return jsonError(400, "Password must be at least 6 characters");
      }

      const { data: newUser, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName || email,
          must_change_password: true,
        },
      });
      if (createErr || !newUser.user) {
        return jsonError(400, createErr?.message ?? "Failed to create user");
      }

      const userId = newUser.user.id;

      await supabaseAdmin
        .from("profiles")
        .upsert({ id: userId, full_name: fullName || null, email }, { onConflict: "id" });

      const roleError = await replaceUserRole(userId, role);
      if (roleError) {
        return jsonError(500, `User created but role assignment failed: ${roleError}`);
      }

      return jsonResponse(201, {
        id: userId,
        email,
        role,
        full_name: fullName || null,
        must_change_password: true,
      });
    }

    if (action === "update") {
      const userId = typeof body["user_id"] === "string" ? body["user_id"] : "";
      const email = typeof body["email"] === "string" ? body["email"].trim() : "";
      const fullName = typeof body["full_name"] === "string" ? body["full_name"].trim() : "";
      const role = body["role"];

      if (!userId) {
        return jsonError(400, "user_id is required");
      }
      if (role !== undefined && !isValidRole(role)) {
        return jsonError(400, "Invalid role");
      }

      const { data: targetData, error: targetErr } = await supabaseAdmin.auth.admin.getUserById(userId);
      if (targetErr || !targetData.user) {
        return jsonError(404, "User not found");
      }

      if (role !== undefined) {
        if (userId === caller.id && role !== "admin") {
          return jsonError(400, "You cannot change your own role");
        }
        const adminIds = await getAdminUserIds();
        if (adminIds.has(userId) && role !== "admin" && adminIds.size <= 1) {
          return jsonError(400, "Cannot demote the only admin. At least one admin is required at all times.");
        }
      }

      const targetUser = targetData.user;
      const nextEmail = email || targetUser.email || "";
      const authUpdate: {
        email?: string;
        email_confirm?: boolean;
        user_metadata: Record<string, unknown>;
      } = {
        user_metadata: {
          ...(targetUser.user_metadata ?? {}),
          full_name: fullName || nextEmail,
        },
      };
      if (nextEmail && nextEmail !== targetUser.email) {
        authUpdate.email = nextEmail;
        authUpdate.email_confirm = true;
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, authUpdate);
      if (updateErr) {
        return jsonError(400, updateErr.message);
      }

      const { error: profileErr } = await supabaseAdmin
        .from("profiles")
        .upsert({ id: userId, full_name: fullName || null, email: nextEmail }, { onConflict: "id" });
      if (profileErr) {
        return jsonError(500, profileErr.message);
      }

      if (isValidRole(role)) {
        const roleError = await replaceUserRole(userId, role);
        if (roleError) return jsonError(500, roleError);
      }

      return jsonResponse(200, {
        id: userId,
        email: nextEmail,
        full_name: fullName || null,
        role,
      });
    }

    if (action === "update_role") {
      const userId = typeof body["user_id"] === "string" ? body["user_id"] : "";
      const role = body["role"];
      if (!userId || !role) {
        return jsonError(400, "user_id and role are required");
      }
      if (!isValidRole(role)) {
        return jsonError(400, "Invalid role");
      }
      if (userId === caller.id) {
        return jsonError(400, "You cannot change your own role");
      }

      const adminIds = await getAdminUserIds();
      if (adminIds.has(userId) && role !== "admin" && adminIds.size <= 1) {
        return jsonError(400, "Cannot demote the only admin. At least one admin is required at all times.");
      }

      const roleError = await replaceUserRole(userId, role);
      if (roleError) return jsonError(500, roleError);

      return jsonResponse(200, { user_id: userId, role });
    }

    if (action === "admin_reset_password") {
      const userId = typeof body["user_id"] === "string" ? body["user_id"] : "";
      const newPassword = typeof body["new_password"] === "string" ? body["new_password"] : "";
      if (!userId || !newPassword) {
        return jsonError(400, "user_id and new_password are required");
      }
      if (newPassword.length < 6) {
        return jsonError(400, "New password must be at least 6 characters");
      }
      if (userId === caller.id) {
        return jsonError(400, "Use the password change option for your own account");
      }

      const { data: targetData, error: targetErr } = await supabaseAdmin.auth.admin.getUserById(userId);
      if (targetErr || !targetData.user) {
        return jsonError(404, "User not found");
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        password: newPassword,
        user_metadata: {
          ...(targetData.user.user_metadata ?? {}),
          must_change_password: true,
        },
      });
      if (updateErr) {
        return jsonError(500, updateErr.message);
      }

      return jsonResponse(200, { reset: true, user_id: userId });
    }

    if (action === "delete") {
      const userId = typeof body["user_id"] === "string" ? body["user_id"] : "";
      if (!userId) {
        return jsonError(400, "user_id is required");
      }
      if (userId === caller.id) {
        return jsonError(400, "You cannot delete your own account");
      }

      const adminIds = await getAdminUserIds();
      if (adminIds.has(userId) && adminIds.size <= 1) {
        return jsonError(400, "Cannot delete the only admin. At least one admin is required at all times.");
      }

      await clearUserCreatedByReferences(userId);
      await supabaseAdmin.from("user_roles").delete().eq("user_id", userId);
      await supabaseAdmin.from("profiles").delete().eq("id", userId);

      const { error: delErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (delErr) {
        return jsonError(500, delErr.message);
      }

      return jsonResponse(200, { deleted: true, user_id: userId });
    }

    return jsonError(400, "Unknown action");
  } catch (err) {
    return jsonError(500, err instanceof Error ? err.message : "Internal error");
  }
}
