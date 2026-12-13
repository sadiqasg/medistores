import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Menu, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMe, useSettings } from "@/hooks/useMe";
import { useRouterState } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { clearPasswordPromptSkip } from "@/components/DefaultPasswordPrompt";

type NavItem = { to: string; label: string };
type NavGroup = { heading: string; items: NavItem[] };

const ADMIN_NAV: NavGroup[] = [
  {
    heading: "Overview",
    items: [{ to: "/dashboard", label: "Dashboard" }],
  },
  {
    heading: "Trade",
    items: [
      { to: "/inventory", label: "Inventory" },
      { to: "/sales", label: "Sales" },
      { to: "/customers", label: "Customers" },
    ],
  },
  {
    heading: "Finance",
    items: [
      { to: "/expenses", label: "Expenses" },
      { to: "/rebates", label: "Rebates" },
      { to: "/reports/financials", label: "Financials" },
    ],
  },
  {
    heading: "System",
    items: [
      { to: "/family/ledger", label: "Family Ledger" },
      { to: "/settings", label: "Settings" }],
  },
];

const STAFF_NAV: NavGroup[] = [
  {
    heading: "Overview",
    items: [{ to: "/dashboard", label: "Dashboard" }],
  },
  {
    heading: "Trade",
    items: [
      { to: "/inventory", label: "Inventory" },
      { to: "/sales", label: "Sales" },
      { to: "/customers", label: "Customers" },
    ],
  },
];

const VIEWER_NAV: NavGroup[] = [
  {
    heading: "Family",
    items: [
      { to: "/dashboard", label: "Overview" },
      { to: "/my-payouts", label: "My Payouts" },
    ],
  },
];

export function AppLoadingBar() {
  const routerState = useRouterState();
  const isLoading = routerState.status === "pending";
  return (
    <div
      className={cn(
        "fixed left-0 top-0 z-[100] h-0.5 bg-primary transition-opacity duration-300",
        isLoading ? "opacity-100" : "opacity-0",
      )}
      style={{ width: isLoading ? "100%" : "0%", transition: isLoading ? "width 0.4s ease-out" : "none" }}
    />
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const { data: settings } = useSettings();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const navGroups =
    me?.role === "admin" ? ADMIN_NAV : me?.role === "staff" ? STAFF_NAV : VIEWER_NAV;

  const signOut = async () => {
    clearPasswordPromptSkip(me?.user.id);
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  };

  const roleLabel =
    me?.role === "admin" ? "Admin ledger" : me?.role === "staff" ? "Operations" : "Family view";

  return (
    <div className="min-h-screen md:flex">
      {/* Sidebar — sticky on desktop so it stays in place while the page scrolls */}
      <aside className="bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto">
        <div className="flex items-center justify-between border-b border-sidebar-border px-4 py-3.5">
          <div>
            <div className="font-serif text-base font-semibold leading-tight">
              {settings?.business_name ?? "Medina Stores"}
            </div>
            <div className="text-[0.66rem] uppercase tracking-[0.18em] opacity-60">{roleLabel}</div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden p-1"
            onClick={() => setOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            <Menu className="h-5 w-5" />
          </Button>
        </div>

        <nav className={cn("px-2 py-2 md:block", open ? "block" : "hidden")}>
          {navGroups.map((group, gi) => (
            <div key={group.heading} className={gi > 0 ? "mt-4" : ""}>
              <div className="px-2 pb-1 pt-1 text-[0.62rem] font-medium uppercase tracking-[0.16em] opacity-40">
                {group.heading}
              </div>
              {group.items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className="block px-2 py-2 text-sm transition-colors duration-200 ease-in-out hover:bg-sidebar-accent"
                  activeProps={{
                    className:
                      "block px-2 py-2 text-sm bg-sidebar-accent border-l-2 border-primary font-medium",
                  }}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          ))}

          <div className="mt-4 border-t border-sidebar-border pt-3">
            <div className="px-2 pb-2 text-xs opacity-60 truncate">{me?.user.email}</div>
            <Button
              variant="ghost"
              onClick={signOut}
              className="flex w-full justify-start px-2 py-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </div>
        </nav>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-6xl min-w-0">{children}</div>
      </main>
    </div>
  );
}
