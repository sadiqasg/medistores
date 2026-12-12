import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/profit-loss")({
  beforeLoad: () => {
    throw redirect({ to: "/reports/financials", replace: true });
  },
  component: () => null,
});
