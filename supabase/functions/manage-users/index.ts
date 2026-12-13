import { createClient } from "npm:@supabase/supabase-js@2.50.5";

const VALID_ROLES = ["admin", "staff", "family_viewer"] as const;
const DEFAULT_PASSWORDS: Record<string, string> = {
  admin: "MStore123",
  staff: "MStore456",
  family_viewer: "MStore789",
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonError(401, "Missing authorization header");
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: callerData, error: callerErr } = await callerClient.auth.getUser();
    if (callerErr || !callerData.user) {
      return jsonError(401, "Unauthorized");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const getAdminIds = async () => {
      const { data } = await adminClient
        .from("user_roles")
        .select("user_id")
        .eq("role", "admin");
      return new Set((data ?? []).map((r) => r.user_id));
    };

    const replaceUserRole = async (userId: string, role: string) => {
      const { error: delErr } = await adminClient
        .from("user_roles")
        .delete()
        .eq("user_id", userId);
      if (delErr) return delErr.message;

      const { error: insErr } = await adminClient
        .from("user_roles")
        .insert({ user_id: userId, role });
      if (insErr) return insErr.message;

      return null;
    };

    const { data: callerRoles } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", callerData.user.id);

    const isAdmin = (callerRoles ?? []).some((r) => r.role === "admin");

    const body = await req.json();
    const action = body.action;

    // Self-service password change — any authenticated user can change their own password
    if (action === "change_password") {
      const { current_password, new_password } = body;
      if (!current_password || !new_password) {
        return jsonError(400, "current_password and new_password are required");
      }
      if (new_password.length < 6) {
        return jsonError(400, "New password must be at least 6 characters");
      }

      const { error: verifyErr } = await callerClient.auth.signInWithPassword({
        email: callerData.user.email!,
        password: current_password,
      });
      if (verifyErr) {
        return jsonError(400, "Current password is incorrect");
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(
        callerData.user.id,
        {
          password: new_password,
          user_metadata: {
            ...(callerData.user.user_metadata ?? {}),
            must_change_password: false,
          },
        },
      );
      if (updateErr) {
        return jsonError(500, updateErr.message);
      }

      return jsonResponse(200, { changed: true });
    }

    // All remaining actions require admin
    if (!isAdmin) {
      return jsonError(403, "Only admins can manage users");
    }

    if (action === "admin_reset_password") {
      const { user_id, new_password } = body;
      if (!user_id || !new_password) {
        return jsonError(400, "user_id and new_password are required");
      }
      if (new_password.length < 6) {
        return jsonError(400, "New password must be at least 6 characters");
      }
      if (user_id === callerData.user.id) {
        return jsonError(400, "Use the password change option for your own account");
      }

      const { data: targetData, error: targetErr } = await adminClient.auth.admin.getUserById(user_id);
      if (targetErr || !targetData.user) {
        return jsonError(404, "User not found");
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(
        user_id,
        {
          password: new_password,
          user_metadata: {
            ...(targetData.user.user_metadata ?? {}),
            must_change_password: true,
          },
        },
      );
      if (updateErr) {
        return jsonError(500, updateErr.message);
      }

      return jsonResponse(200, { reset: true, user_id });
    }

    if (action === "create") {
      const email = typeof body.email === "string" ? body.email.trim() : "";
      const rawPassword = typeof body.password === "string" ? body.password : "";
      const full_name = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const role = body.role;

      if (!email || !role) {
        return jsonError(400, "email and role are required");
      }
      if (!VALID_ROLES.includes(role)) {
        return jsonError(400, "Invalid role");
      }
      const password = rawPassword.trim() || DEFAULT_PASSWORDS[role];
      if (password.length < 6) {
        return jsonError(400, "Password must be at least 6 characters");
      }

      const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: full_name || email,
          must_change_password: true,
        },
      });

      if (createErr) {
        return jsonError(400, createErr.message);
      }

      const userId = newUser.user.id;

      await adminClient
        .from("profiles")
        .upsert({ id: userId, full_name: full_name || null, email }, { onConflict: "id" });

      const roleErr = await replaceUserRole(userId, role);
      if (roleErr) {
        return jsonError(500, `User created but role assignment failed: ${roleErr}`);
      }

      return jsonResponse(201, {
        id: userId,
        email,
        role,
        full_name: full_name || null,
        must_change_password: true,
      });
    }

    if (action === "update") {
      const { user_id, email, full_name, role } = body;
      if (!user_id) {
        return jsonError(400, "user_id is required");
      }
      if (role !== undefined && !VALID_ROLES.includes(role)) {
        return jsonError(400, "Invalid role");
      }

      const { data: targetData, error: targetErr } = await adminClient.auth.admin.getUserById(user_id);
      if (targetErr || !targetData.user) {
        return jsonError(404, "User not found");
      }

      if (role !== undefined) {
        if (user_id === callerData.user.id && role !== "admin") {
          return jsonError(400, "You cannot change your own role");
        }
        const adminIds = await getAdminIds();
        if (adminIds.has(user_id) && role !== "admin" && adminIds.size <= 1) {
          return jsonError(400, "Cannot demote the only admin. At least one admin is required at all times.");
        }
      }

      const targetUser = targetData.user;
      const nextEmail = typeof email === "string" && email.trim() ? email.trim() : targetUser.email ?? "";
      const nextName = typeof full_name === "string" ? full_name.trim() : "";

      const authUpdate: Record<string, unknown> = {
        user_metadata: {
          ...(targetUser.user_metadata ?? {}),
          full_name: nextName || nextEmail,
        },
      };
      if (nextEmail && nextEmail !== targetUser.email) {
        authUpdate.email = nextEmail;
        authUpdate.email_confirm = true;
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(user_id, authUpdate);
      if (updateErr) {
        return jsonError(400, updateErr.message);
      }

      await adminClient
        .from("profiles")
        .upsert({ id: user_id, full_name: nextName || null, email: nextEmail }, { onConflict: "id" });

      if (role !== undefined) {
        const roleErr = await replaceUserRole(user_id, role);
        if (roleErr) return jsonError(500, roleErr);
      }

      return jsonResponse(200, { id: user_id, email: nextEmail, full_name: nextName || null, role });
    }

    if (action === "update_role") {
      const { user_id, role } = body;
      if (!user_id || !role) {
        return jsonError(400, "user_id and role are required");
      }
      if (!VALID_ROLES.includes(role)) {
        return jsonError(400, "Invalid role");
      }
      if (user_id === callerData.user.id) {
        return jsonError(400, "You cannot change your own role");
      }

      const adminIds = await getAdminIds();
      if (adminIds.has(user_id) && role !== "admin" && adminIds.size <= 1) {
        return jsonError(400, "Cannot demote the only admin. At least one admin is required at all times.");
      }

      const roleErr = await replaceUserRole(user_id, role);
      if (roleErr) {
        return jsonError(500, roleErr);
      }

      return jsonResponse(200, { user_id, role });
    }

    if (action === "delete") {
      const { user_id } = body;
      if (!user_id) {
        return jsonError(400, "user_id is required");
      }
      if (user_id === callerData.user.id) {
        return jsonError(400, "You cannot delete your own account");
      }

      const adminIds = await getAdminIds();
      if (adminIds.has(user_id) && adminIds.size <= 1) {
        return jsonError(400, "Cannot delete the only admin. At least one admin is required at all times.");
      }

      for (const table of ["sales", "expenses", "inventory_transactions", "profit_distributions", "rebates"]) {
        await adminClient.from(table).update({ created_by: null }).eq("created_by", user_id);
      }

      await adminClient.from("user_roles").delete().eq("user_id", user_id);
      await adminClient.from("profiles").delete().eq("id", user_id);

      const { error: delErr } = await adminClient.auth.admin.deleteUser(user_id);
      if (delErr) {
        return jsonError(500, delErr.message);
      }

      return jsonResponse(200, { deleted: true, user_id });
    }

    if (action === "list") {
      const { data: users } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
      const { data: profiles } = await adminClient.from("profiles").select("*");
      const { data: roles } = await adminClient.from("user_roles").select("*");

      const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));
      const roleMap = new Map();
      for (const r of roles ?? []) {
        roleMap.set(r.user_id, r.role);
      }

      const result = (users.users ?? []).map((u) => ({
        id: u.id,
        email: u.email,
        full_name: profileMap.get(u.id)?.full_name ?? u.user_metadata?.full_name ?? "",
        role: roleMap.get(u.id) ?? "family_viewer",
        created_at: u.created_at,
        must_change_password: Boolean(u.user_metadata?.must_change_password),
      }));

      return jsonResponse(200, { users: result });
    }

    return jsonError(400, "Unknown action");
  } catch (err) {
    return jsonError(500, err instanceof Error ? err.message : "Internal error");
  }
});

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function jsonError(status: number, message: string) {
  return jsonResponse(status, { error: message });
}
