import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { DefaultPasswordPrompt } from "@/components/DefaultPasswordPrompt";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user) throw redirect({ to: "/auth" });
    return { user: data.session.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const routeKey = useRouterState({ select: (s) => s.location.pathname });

  return (
    <AppShell>
      <DefaultPasswordPrompt />
      <div key={routeKey} className="page-enter">
        <Outlet />
      </div>
    </AppShell>
  );
}
