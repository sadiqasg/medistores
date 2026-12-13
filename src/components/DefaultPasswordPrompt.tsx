import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/useMe";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AsyncButton, Field, FormError, useSubmit } from "@/components/medina/shared";

const skipStorageKey = (userId: string) => `medina_skip_pw_prompt_${userId}`;

export function clearPasswordPromptSkip(userId?: string) {
  if (typeof window === "undefined" || !userId) return;
  window.sessionStorage.removeItem(skipStorageKey(userId));
}

export function DefaultPasswordPrompt() {
  const me = useMe();
  const queryClient = useQueryClient();
  const user = me.data?.user;
  const mustChange = Boolean(user?.user_metadata?.["must_change_password"]);

  const [dismissedForUser, setDismissedForUser] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const isSkippedInSession =
    typeof window !== "undefined" &&
    Boolean(user?.id && window.sessionStorage.getItem(skipStorageKey(user.id)) === "1");

  const open = Boolean(user && mustChange && !isSkippedInSession && dismissedForUser !== user.id);

  const handleSkip = () => {
    if (!user) return;
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(skipStorageKey(user.id), "1");
    }
    setDismissedForUser(user.id);
    setNewPassword("");
    setConfirmPassword("");
  };

  const changePassword = useSubmit(async () => {
    if (!user) return;
    if (!newPassword || newPassword.length < 6) {
      throw new Error("New password must be at least 6 characters");
    }
    if (newPassword !== confirmPassword) {
      throw new Error("Passwords do not match");
    }

    const { error } = await supabase.auth.updateUser({
      password: newPassword,
      data: { must_change_password: false },
    });
    if (error) throw error;

    clearPasswordPromptSkip(user.id);
    await supabase.auth.refreshSession();
    queryClient.invalidateQueries({ queryKey: ["me"] });
    toast.success("Password updated successfully");
    setNewPassword("");
    setConfirmPassword("");
    setDismissedForUser(user.id);
  });

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleSkip();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Change your default password</DialogTitle>
          <DialogDescription>
            You logged in with a default password. Choose a personal password now to secure your account, or skip for later.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={changePassword.submit} className="space-y-4">
          <Field label="New password" hint="At least 6 characters">
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                autoComplete="new-password"
                className="pr-10"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-2.5 text-muted-foreground transition-colors duration-200 hover:text-foreground"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <Field label="Confirm new password">
            <Input
              type={showPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              autoComplete="new-password"
            />
          </Field>
          <FormError message={changePassword.error} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={handleSkip} disabled={changePassword.busy}>
              Skip for now
            </Button>
            <AsyncButton type="submit" busy={changePassword.busy}>
              <KeyRound className="h-4 w-4" /> Update password
            </AsyncButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
