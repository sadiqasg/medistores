import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, ShieldCheck, UserCog, Eye, EyeOff, Loader2, KeyRound, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMe, useSettings } from "@/hooks/useMe";
import { PageHeader, Sheet, Empty, Tag } from "@/components/ledger";
import { Field, FormError, AsyncButton, useSubmit, AmountField } from "@/components/medina/shared";
import { formatDate } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Medina Stores" },
      { name: "description", content: "Business profile and team member management." },
      { property: "og:title", content: "Settings — Medina Stores" },
      { property: "og:description", content: "Business profile and team member management." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

type TeamMember = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  created_at: string;
  must_change_password?: boolean;
};

const DEFAULT_PASSWORDS: Record<string, string> = {
  admin: "MStore123",
  staff: "MStore456",
  family_viewer: "MStore789",
};

async function callManageUsers(body: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Not authenticated");

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${session.access_token}`,
  };

  let res = await fetch("/api/manage-users", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (res.status === 404 || res.status === 503) {
    res = await fetch(`${import.meta.env["VITE_SUPABASE_URL"]}/functions/v1/manage-users`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? "Request failed");
  }
  return res.json();
}

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  staff: "Staff",
  family_viewer: "Family viewer",
};

const ROLE_ICONS: Record<string, typeof ShieldCheck> = {
  admin: ShieldCheck,
  staff: UserCog,
  family_viewer: Eye,
};

const CURRENCIES = [
  { code: "NGN", symbol: "₦", label: "Nigerian Naira (₦)" },
  { code: "USD", symbol: "$", label: "US Dollar ($)" },
  { code: "EUR", symbol: "€", label: "Euro (€)" },
  { code: "GBP", symbol: "£", label: "British Pound (£)" },
  { code: "GHS", symbol: "₵", label: "Ghanaian Cedi (₵)" },
  { code: "KES", symbol: "KSh", label: "Kenyan Shilling (KSh)" },
  { code: "ZAR", symbol: "R", label: "South African Rand (R)" },
];

function SettingsPage() {
  const me = useMe();
  const isAdmin = me.data?.role === "admin";
  const [tab, setTab] = useState<"business" | "team" | "account">("business");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your business profile, team members and account"
      />

      <div className="flex items-center gap-1 border-b border-rule">
        <button
          onClick={() => setTab("business")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors duration-200 ease-in-out ${tab === "business" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          Business profile
        </button>
        <button
          onClick={() => setTab("team")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors duration-200 ease-in-out ${tab === "team" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          Team members
        </button>
        <button
          onClick={() => setTab("account")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors duration-200 ease-in-out ${tab === "account" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          My account
        </button>
      </div>

      {tab === "business" ? <BusinessProfile isAdmin={isAdmin} /> : null}
      {tab === "team" ? <TeamMembers isAdmin={isAdmin} /> : null}
      {tab === "account" ? <MyAccount /> : null}
    </div>
  );
}

function BusinessProfile({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const settings = useSettings();
  const data = settings.data;

  const [name, setName] = useState(data?.business_name ?? "");
  const [currencyCode, setCurrencyCode] = useState(data?.currency_code ?? "NGN");
  const [categories, setCategories] = useState((data?.categories ?? []).join(", "));
  const [expenseCats, setExpenseCats] = useState((data?.expense_categories ?? []).join(", "));
  const [openingCashHand, setOpeningCashHand] = useState(String(data?.opening_cash_at_hand ?? ""));
  const [openingCashBank, setOpeningCashBank] = useState(String(data?.opening_cash_in_bank ?? ""));

  // Sync local state when settings load
  const loadedId = data?.id;
  const [syncedId, setSyncedId] = useState<typeof loadedId>(undefined);
  if (loadedId && syncedId !== loadedId) {
    setName(data?.business_name ?? "");
    setCurrencyCode(data?.currency_code ?? "NGN");
    setCategories((data?.categories ?? []).join(", "));
    setExpenseCats((data?.expense_categories ?? []).join(", "));
    setOpeningCashHand(String(data?.opening_cash_at_hand ?? ""));
    setOpeningCashBank(String(data?.opening_cash_in_bank ?? ""));
    setSyncedId(loadedId);
  }

  const save = useSubmit(async () => {
    const payload = {
      business_name: name.trim() || "Medina Stores",
      currency_code: currencyCode,
      currency_symbol: CURRENCIES.find((c) => c.code === currencyCode)?.symbol ?? "₦",
      categories: categories.split(",").map((s) => s.trim()).filter(Boolean),
      expense_categories: expenseCats.split(",").map((s) => s.trim()).filter(Boolean),
      opening_cash_at_hand: Number(openingCashHand) || 0,
      opening_cash_in_bank: Number(openingCashBank) || 0,
    };
    const { error } = await supabase.from("business_settings").update(payload).eq("id", data!.id);
    if (error) throw error;
    toast.success("Business profile saved");
    queryClient.invalidateQueries({ queryKey: ["business_settings"] });
  });

  if (settings.isLoading) {
    return <div className="py-10 text-center text-sm text-muted-foreground">Loading settings…</div>;
  }
  if (settings.isError || !data) {
    return <div className="py-10 text-center text-sm text-primary">Could not load business settings.</div>;
  }

  return (
    <div className="space-y-6">
      <Sheet title="Business details">
        <div className="space-y-4 px-4 py-4">
          <Field label="Business name">
            <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!isAdmin} placeholder="Medina Stores" />
          </Field>
          <Field label="Currency">
            <Select value={currencyCode} onValueChange={setCurrencyCode} disabled={!isAdmin}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem value={c.code} key={c.code}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </Sheet>

      <Sheet title="Product categories" description="Comma-separated list of categories used in inventory">
        <div className="px-4 py-4">
          <Textarea
            value={categories}
            onChange={(e) => setCategories(e.target.value)}
            disabled={!isAdmin}
            rows={3}
            placeholder="Coca-Cola, Fanta, Sprite, Water, Energy, Other"
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {categories.split(",").map((s) => s.trim()).filter(Boolean).map((cat, i) => (
              <Tag key={i} tone="steel">{cat}</Tag>
            ))}
          </div>
        </div>
      </Sheet>

      <Sheet title="Expense categories" description="Comma-separated list of categories used in expenses">
        <div className="px-4 py-4">
          <Textarea
            value={expenseCats}
            onChange={(e) => setExpenseCats(e.target.value)}
            disabled={!isAdmin}
            rows={3}
            placeholder="Rent, Transport, Salaries, Utilities, Maintenance, Other"
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {expenseCats.split(",").map((s) => s.trim()).filter(Boolean).map((cat, i) => (
              <Tag key={i} tone="steel">{cat}</Tag>
            ))}
          </div>
        </div>
      </Sheet>

      <Sheet title="Opening cash balances" description="Starting cash amounts used in the balance sheet">
        <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
          <AmountField label="Cash at hand" value={openingCashHand} onChange={setOpeningCashHand} hint="Physical cash in the store" />
          <AmountField label="Cash in bank" value={openingCashBank} onChange={setOpeningCashBank} hint="Cash in the business bank account" />
        </div>
      </Sheet>

      {isAdmin ? (
        <div className="flex justify-end">
          <AsyncButton busy={save.busy} onClick={save.submit}>Save changes</AsyncButton>
        </div>
      ) : null}

      <FormError message={save.error} />
    </div>
  );
}

function MyAccount() {
  const me = useMe();
  const queryClient = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const changePassword = useSubmit(async () => {
    if (!currentPassword || !newPassword) throw new Error("Fill in your current and new password");
    if (newPassword.length < 6) throw new Error("New password must be at least 6 characters");
    if (newPassword !== confirmPassword) throw new Error("New passwords do not match");

    await callManageUsers({
      action: "change_password",
      current_password: currentPassword,
      new_password: newPassword,
    });
    await supabase.auth.refreshSession();
    queryClient.invalidateQueries({ queryKey: ["me"] });
    toast.success("Password changed successfully");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  });

  const profile = me.data?.profile;
  const email = me.data?.user?.email ?? "";
  const fullName = profile?.full_name ?? "";

  return (
    <div className="space-y-6">
      <Sheet title="Account details">
        <div className="space-y-3 px-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="stat-label">Name</div>
              <div className="mt-1 text-sm font-medium">{fullName || "—"}</div>
            </div>
            <div>
              <div className="stat-label">Email</div>
              <div className="mt-1 text-sm font-medium">{email}</div>
            </div>
          </div>
        </div>
      </Sheet>

      <Sheet title="Change password" description="Update your login password">
        <form onSubmit={changePassword.submit} className="space-y-4 px-4 py-4">
          <Field label="Current password">
            <div className="relative">
              <Input
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-3 top-2.5 text-muted-foreground transition-colors duration-200 hover:text-foreground"
                aria-label={showCurrent ? "Hide password" : "Show password"}
              >
                {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="New password" hint="At least 6 characters">
              <div className="relative">
                <Input
                  type={showNew ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  className="absolute right-3 top-2.5 text-muted-foreground transition-colors duration-200 hover:text-foreground"
                  aria-label={showNew ? "Hide password" : "Show password"}
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <Field label="Confirm new password">
              <Input
                type={showNew ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                autoComplete="new-password"
              />
            </Field>
          </div>
          <FormError message={changePassword.error} />
          <div className="flex justify-end">
            <AsyncButton busy={changePassword.busy} onClick={changePassword.submit}>
              <KeyRound className="h-4 w-4" /> Change password
            </AsyncButton>
          </div>
        </form>
      </Sheet>
    </div>
  );
}

function TeamMembers({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const me = useMe();

  const loadMembers = async () => {
    setLoading(true); setLoadError(null);
    try {
      const data = await callManageUsers({ action: "list" });
      setMembers(data.users ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load team members");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (me.isLoading) return;
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    void loadMembers();
  }, [isAdmin, me.isLoading]);

  const [addOpen, setAddOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("staff");
  const [invitePassword, setInvitePassword] = useState(DEFAULT_PASSWORDS["staff"]);
  const [showInvitePw, setShowInvitePw] = useState(false);
  const [inviteName, setInviteName] = useState("");

  const [editTarget, setEditTarget] = useState<TeamMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState("staff");

  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [newRole, setNewRole] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<TeamMember | null>(null);
  const [resetTarget, setResetTarget] = useState<TeamMember | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [showResetPw, setShowResetPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const adminCount = members.filter((m) => m.role === "admin").length;

  const submitInvite = useSubmit(async () => {
    if (!inviteEmail.trim()) throw new Error("Email is required");
    const defaultForRole = DEFAULT_PASSWORDS[inviteRole] ?? "MStore789";
    const passwordToUse = invitePassword.trim() || defaultForRole;
    if (passwordToUse.length < 6) throw new Error("Password must be at least 6 characters");

    await callManageUsers({
      action: "create",
      email: inviteEmail.trim(),
      password: passwordToUse,
      full_name: inviteName.trim() || null,
      role: inviteRole,
    });
    toast.success(`${inviteEmail.trim()} added as ${ROLE_LABELS[inviteRole]} (default password: ${passwordToUse})`);
    setInviteEmail("");
    setInviteRole("staff");
    setInvitePassword(DEFAULT_PASSWORDS["staff"]);
    setShowInvitePw(false);
    setInviteName("");
    setAddOpen(false);
    await loadMembers();
    queryClient.invalidateQueries({ queryKey: ["me"] });
  });

  const submitEdit = useSubmit(async () => {
    if (!editTarget) return;
    if (!editEmail.trim()) throw new Error("Email is required");

    const isTargetSelf = editTarget.id === me.data?.user?.id;
    const isLastAdmin = editTarget.role === "admin" && adminCount <= 1;
    if ((isTargetSelf || isLastAdmin) && editRole !== "admin" && editTarget.role === "admin") {
      throw new Error("At least one admin is required at all times");
    }

    await callManageUsers({
      action: "update",
      user_id: editTarget.id,
      full_name: editName.trim(),
      email: editEmail.trim(),
      role: editRole,
    });
    toast.success("Team member updated");
    setEditTarget(null);
    await loadMembers();
    queryClient.invalidateQueries({ queryKey: ["me"] });
  });

  const handleChangeRole = async (userId: string, role: string) => {
    setBusy(true); setActionError(null);
    try {
      await callManageUsers({ action: "update_role", user_id: userId, role });
      toast.success("Role updated");
      setEditingRole(null);
      await loadMembers();
      queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update role");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true); setActionError(null);
    try {
      await callManageUsers({ action: "delete", user_id: deleteTarget.id });
      toast.success(`${deleteTarget.email} removed`);
      setDeleteTarget(null);
      await loadMembers();
      queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to remove user");
    } finally {
      setBusy(false);
    }
  };

  const handleAdminReset = async () => {
    if (!resetTarget) return;
    if (!resetPassword || resetPassword.length < 6) {
      setActionError("New password must be at least 6 characters");
      return;
    }
    setBusy(true); setActionError(null);
    try {
      await callManageUsers({ action: "admin_reset_password", user_id: resetTarget.id, new_password: resetPassword });
      toast.success(`Password reset for ${resetTarget.email}`);
      setResetTarget(null);
      setResetPassword("");
      setShowResetPw(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to reset password");
    } finally {
      setBusy(false);
    }
  };

  if (loading || me.isLoading) {
    return <div className="py-10 text-center text-sm text-muted-foreground">Loading team members…</div>;
  }
  if (!isAdmin) {
    return <div className="py-10 text-center text-sm text-muted-foreground">Only admins can view and manage team members.</div>;
  }
  if (loadError) {
    return <div className="py-10 text-center text-sm text-primary">{loadError}</div>;
  }

  return (
    <div className="space-y-6">
      <Sheet
        title={`Team members — ${members.length} active`}
        action={isAdmin ? (
          <Dialog
            open={addOpen}
            onOpenChange={(v) => {
              setAddOpen(v);
              if (!v) {
                setInviteEmail("");
                setInviteRole("staff");
                setInvitePassword(DEFAULT_PASSWORDS["staff"]);
                setShowInvitePw(false);
                setInviteName("");
              }
            }}
          >
            <DialogTrigger asChild>
              <Button size="sm"><Plus /> Add member</Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Add a team member</DialogTitle>
              </DialogHeader>
              <form onSubmit={submitInvite.submit} className="space-y-4">
                <Field label="Full name (optional)">
                  <Input value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder="Jane Doe" />
                </Field>
                <Field label="Email address">
                  <Input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required placeholder="jane@example.com" />
                </Field>
                <Field label="Role">
                  <Select
                    value={inviteRole}
                    onValueChange={(nextRole) => {
                      const isUsingDefault = Object.values(DEFAULT_PASSWORDS).includes(invitePassword.trim()) || !invitePassword.trim();
                      setInviteRole(nextRole);
                      if (isUsingDefault) {
                        setInvitePassword(DEFAULT_PASSWORDS[nextRole] ?? "MStore789");
                      }
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin — full access</SelectItem>
                      <SelectItem value="staff">Staff — sales, inventory, customers</SelectItem>
                      <SelectItem value="family_viewer">Family viewer — dashboard & payouts only</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field
                  label="Default password"
                  hint={`Default for ${ROLE_LABELS[inviteRole] ?? inviteRole}: "${DEFAULT_PASSWORDS[inviteRole] ?? "MStore789"}". They will be prompted to change it on login.`}
                >
                  <div className="relative">
                    <Input
                      type={showInvitePw ? "text" : "password"}
                      value={invitePassword}
                      onChange={(e) => setInvitePassword(e.target.value)}
                      required
                      placeholder={DEFAULT_PASSWORDS[inviteRole] ?? "MStore789"}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowInvitePw((v) => !v)}
                      className="absolute right-3 top-2.5 text-muted-foreground transition-colors duration-200 hover:text-foreground"
                      aria-label={showInvitePw ? "Hide password" : "Show password"}
                    >
                      {showInvitePw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </Field>
                <FormError message={submitInvite.error} />
                <div className="flex justify-end pt-2">
                  <AsyncButton busy={submitInvite.busy} onClick={submitInvite.submit}>Add member</AsyncButton>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      >
        {members.length === 0 ? (
          <Empty>No team members found.</Empty>
        ) : (
          <table className="ledger">
            <thead>
              <tr>
                <th>Member</th>
                <th>Email</th>
                <th>Role</th>
                <th>Added</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const Icon = ROLE_ICONS[m.role] ?? Eye;
                const isSelf = m.id === me.data?.user?.id;
                const isLastAdmin = m.role === "admin" && adminCount <= 1;
                const canChangeRole = isAdmin && !isSelf && !isLastAdmin;
                const canDelete = isAdmin && !isSelf && !isLastAdmin;
                return (
                  <tr key={m.id} className="transition-colors duration-200 ease-in-out">
                    <td className="font-medium">
                      {m.full_name || "—"}
                      {isSelf ? <span className="ml-2 text-xs text-muted-foreground">(you)</span> : null}
                    </td>
                    <td className="text-muted-foreground">{m.email}</td>
                    <td>
                      {editingRole === m.id ? (
                        <Select
                          value={newRole}
                          onValueChange={(v) => { setNewRole(v); void handleChangeRole(m.id, v); }}
                          disabled={busy}
                        >
                          <SelectTrigger className="h-7 w-36 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">Admin</SelectItem>
                            <SelectItem value="staff">Staff</SelectItem>
                            <SelectItem value="family_viewer">Family viewer</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <button
                          onClick={() => { if (canChangeRole) { setEditingRole(m.id); setNewRole(m.role); } }}
                          disabled={!canChangeRole}
                          title={isLastAdmin ? "At least one admin is required at all times" : undefined}
                          className={`inline-flex items-center gap-1.5 ${canChangeRole ? "cursor-pointer hover:opacity-70" : "cursor-default"}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <Tag tone={m.role === "admin" ? "danger" : m.role === "staff" ? "positive" : "steel"}>
                            {ROLE_LABELS[m.role] ?? m.role}
                          </Tag>
                        </button>
                      )}
                    </td>
                    <td className="text-muted-foreground">{formatDate(m.created_at)}</td>
                    <td>
                      {isAdmin ? (
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={() => {
                              setEditTarget(m);
                              setEditName(m.full_name ?? "");
                              setEditEmail(m.email ?? "");
                              setEditRole(m.role);
                              setActionError(null);
                            }}
                            aria-label={`Edit ${m.email}`}
                            title="Edit member"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          {!isSelf ? (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                onClick={() => { setResetTarget(m); setResetPassword(""); setShowResetPw(false); setActionError(null); }}
                                aria-label={`Reset password for ${m.email}`}
                                title="Reset password"
                              >
                                <KeyRound className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={!canDelete}
                                title={isLastAdmin ? "Cannot delete the only admin" : "Remove member"}
                                className="h-7 w-7 text-muted-foreground hover:text-primary disabled:opacity-40"
                                onClick={() => setDeleteTarget(m)}
                                aria-label={`Remove ${m.email}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Sheet>

      {isAdmin ? (
        <div className="rounded-md border border-rule bg-sidebar-accent/20 px-4 py-3">
          <p className="text-sm text-muted-foreground">
            <ShieldCheck className="mr-1.5 inline h-4 w-4 align-text-bottom" />
            Admins have full access to all areas (at least one admin must remain at all times). Staff can manage sales, inventory and customers. Family viewers can only see the dashboard and their own payouts.
          </p>
        </div>
      ) : null}

      {actionError ? <FormError message={actionError} /> : null}

      {busy ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Working…
        </div>
      ) : null}

      <Dialog open={Boolean(editTarget)} onOpenChange={(v) => { if (!v) setEditTarget(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit team member</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitEdit.submit} className="space-y-4">
            <Field label="Full name">
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Jane Doe" />
            </Field>
            <Field label="Email address">
              <Input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} required placeholder="jane@example.com" />
            </Field>
            <Field
              label="Role"
              hint={
                editTarget && (editTarget.id === me.data?.user?.id || (editTarget.role === "admin" && adminCount <= 1))
                  ? "Role cannot be changed for your own account or the sole admin."
                  : undefined
              }
            >
              <Select
                value={editRole}
                onValueChange={setEditRole}
                disabled={Boolean(editTarget && (editTarget.id === me.data?.user?.id || (editTarget.role === "admin" && adminCount <= 1)))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin — full access</SelectItem>
                  <SelectItem value="staff">Staff — sales, inventory, customers</SelectItem>
                  <SelectItem value="family_viewer">Family viewer — dashboard & payouts only</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <FormError message={submitEdit.error} />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
              <AsyncButton busy={submitEdit.busy} onClick={submitEdit.submit}>Save changes</AsyncButton>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove team member?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {deleteTarget?.email}'s account and revoke all access. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              Remove permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={Boolean(resetTarget)} onOpenChange={(v) => { if (!v) { setResetTarget(null); setResetPassword(""); setShowResetPw(false); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset password — {resetTarget?.email}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Set a new password for this team member. They will be prompted to change it on next login.
            </p>
            <Field label="New password" hint="At least 6 characters">
              <div className="relative">
                <Input
                  type={showResetPw ? "text" : "password"}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pr-10"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowResetPw((v) => !v)}
                  className="absolute right-3 top-2.5 text-muted-foreground transition-colors duration-200 hover:text-foreground"
                  aria-label={showResetPw ? "Hide password" : "Show password"}
                >
                  {showResetPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <FormError message={actionError} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => { setResetTarget(null); setResetPassword(""); }}>Cancel</Button>
              <AsyncButton busy={busy} onClick={handleAdminReset}>Reset password</AsyncButton>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
