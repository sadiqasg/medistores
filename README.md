# Medina Stores Dashboard

Internal operations and finance dashboard for Medina Stores, a family-owned Coca-Cola distributor. Tracks inventory, sales, profit & loss, and profit distribution among family stakeholders.

> Internal tool. Not customer-facing.

## Features

- **Inventory:** product catalog, stock in/out, low-stock alerts, full audit trail
- **Sales:** multi-item sales, payment tracking, outstanding balances, voids with reason logging
- **Expenses & P&L:** expense tracking with receipts, period-based profit & loss, PDF/CSV export
- **Profit distribution:** versioned ownership shares, per-stakeholder ledger, payout history
- **Role-based access:** `admin`, `family_viewer`, `staff`, enforced with Supabase Row-Level Security

## Tech Stack

- React 19, TypeScript, TanStack Start, Tailwind CSS v4
- Supabase (Postgres, Auth, RLS, Edge Functions, Storage)
- Vite, Nitro, pnpm

## Getting Started

**Requirements:** Node.js 22+ and `pnpm`

```sh
pnpm install
pnpm approve            # if prompted for package approvals
cp .env.example .env    # fill in your Supabase URL and keys
pnpm dev
```

## Database Setup

Uses Supabase Cloud (no local Docker required). Update `project_id` in `supabase/config.toml`, then:

```sh
pnpm dlx supabase login
pnpm dlx supabase link --project-ref <NEW_PROJECT_REF>
pnpm dlx supabase db push --remote
pnpm dlx supabase functions deploy manage-users --no-verify-jwt
```

Schema and RLS policies live in `supabase/migrations/`. A default admin user is seeded for testing.
