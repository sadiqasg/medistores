import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Banknote,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useMe, useSettings, useCurrency } from "@/hooks/useMe";
import { useSales, useExpenses, useRebates, useDistributions } from "@/hooks/useMedinaData";
import { PageHeader, Sheet, Empty, Money, Tag, StatCard } from "@/components/ledger";
import { PeriodFilter, exportCsv, ExportButton } from "@/components/medina/shared";
import { formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/money";
import { buildPeriod, previousPeriod, monthKey, monthLabel, type Period } from "@/lib/period";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/reports/financials")({
  head: () => ({
    meta: [
      { title: "Financials — Medina Stores" },
      {
        name: "description",
        content:
          "Profit & loss statement, balance sheet, multi-period summary and cash realization tracker.",
      },
      { property: "og:title", content: "Financials — Medina Stores" },
      {
        property: "og:description",
        content:
          "Profit & loss statement, balance sheet, multi-period summary and cash realization tracker.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FinancialsPage,
});

type Tab = "pnl" | "balance" | "realization";
type BalanceScope = "cumulative" | "period";

type SaleRecord = {
  sale_date: string;
  total_amount: number | string | null;
  total_cost: number | string | null;
  amount_paid: number | string | null;
  is_voided?: boolean | null;
};

type ExpenseRecord = {
  date: string;
  amount: number | string | null;
  category?: string | null;
};

type RebateRecord = {
  rebate_month: string;
  amount: number | string | null;
  status?: string | null;
};

type DistributionRecord = {
  date: string;
  amount: number | string | null;
  distribution_type?: string | null;
};

type SettingsRecord =
  | {
      opening_cash_at_hand?: number | string | null;
      opening_cash_in_bank?: number | string | null;
    }
  | null
  | undefined;

type SectionRow = {
  label: string;
  amount: number;
  kind: "positive" | "negative" | "neutral" | "subtotal" | "total";
  indent?: boolean;
};

function inRange(date: string | null | undefined, from?: string, to?: string): boolean {
  if (!date) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

function computePnlMetrics(
  sales: SaleRecord[],
  expenses: ExpenseRecord[],
  rebates: RebateRecord[],
  from?: string,
  to?: string,
) {
  const saleRows = sales.filter((s) => !s.is_voided && inRange(s.sale_date, from, to));
  const revenue = saleRows.reduce((sum, s) => sum + Number(s.total_amount ?? 0), 0);
  const cogs = saleRows.reduce((sum, s) => sum + Number(s.total_cost ?? 0), 0);

  const rebateRows = rebates.filter((r) => inRange(r.rebate_month, from, to));
  const rebateTotal = rebateRows
    .filter((r) => r.status === "received")
    .reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
  const rebatePending = rebateRows
    .filter((r) => r.status === "pending")
    .reduce((sum, r) => sum + Number(r.amount ?? 0), 0);

  const expenseRows = expenses.filter((e) => inRange(e.date, from, to));
  const totalOpex = expenseRows.reduce((sum, e) => sum + Number(e.amount ?? 0), 0);

  const expenseByCategory = new Map<string, number>();
  for (const e of expenseRows) {
    const cat = e.category ?? "Other";
    expenseByCategory.set(cat, (expenseByCategory.get(cat) ?? 0) + Number(e.amount ?? 0));
  }
  const expenseCategories = Array.from(expenseByCategory.entries()).sort((a, b) => b[1] - a[1]);

  const grossProfit = revenue - cogs;
  const adjustedGrossProfit = grossProfit + rebateTotal;
  const netProfit = adjustedGrossProfit - totalOpex;

  return {
    revenue,
    cogs,
    grossProfit,
    rebateTotal,
    rebatePending,
    adjustedGrossProfit,
    totalOpex,
    netProfit,
    expenseCategories,
    salesCount: saleRows.length,
    expenseCount: expenseRows.length,
    rebateCount: rebateRows.length,
  };
}

function computeBalanceMetrics(
  sales: SaleRecord[],
  expenses: ExpenseRecord[],
  rebates: RebateRecord[],
  distributions: DistributionRecord[],
  settings: SettingsRecord,
  from?: string,
  to?: string,
) {
  const openingCashAtHand = Number(settings?.opening_cash_at_hand ?? 0);
  const openingCashInBank = Number(settings?.opening_cash_in_bank ?? 0);

  const saleRows = sales.filter((s) => !s.is_voided && inRange(s.sale_date, from, to));
  const totalSalesReceived = saleRows.reduce((sum, s) => sum + Number(s.amount_paid ?? 0), 0);
  const totalSalesInvoiced = saleRows.reduce((sum, s) => sum + Number(s.total_amount ?? 0), 0);
  const outstandingReceivables = totalSalesInvoiced - totalSalesReceived;

  const rebatesReceived = rebates
    .filter((r) => r.status === "received" && inRange(r.rebate_month, from, to))
    .reduce((sum, r) => sum + Number(r.amount ?? 0), 0);

  const totalExpenses = expenses
    .filter((e) => inRange(e.date, from, to))
    .reduce((sum, e) => sum + Number(e.amount ?? 0), 0);

  const totalDisbursed = distributions
    .filter((d) => d.distribution_type === "withdrawal" && inRange(d.date, from, to))
    .reduce((sum, d) => sum + Number(d.amount ?? 0), 0);

  const totalCashInflow = totalSalesReceived + rebatesReceived;
  const totalCashOutflow = totalExpenses + totalDisbursed;
  const netCashPosition = totalCashInflow - totalCashOutflow;

  const includeOpening = !from;
  const cashAtHand = (includeOpening ? openingCashAtHand : 0) + netCashPosition;
  const cashInBank = includeOpening ? openingCashInBank : 0;
  const inventoryValue = 0;

  const totalAssets = cashAtHand + cashInBank + outstandingReceivables + inventoryValue;
  const totalLiabilities = 0;
  const netEquity = totalAssets - totalLiabilities;

  return {
    totalSalesReceived,
    totalSalesInvoiced,
    outstandingReceivables,
    rebatesReceived,
    totalExpenses,
    totalDisbursed,
    totalCashInflow,
    totalCashOutflow,
    netCashPosition,
    cashAtHand,
    cashInBank,
    inventoryValue,
    totalAssets,
    totalLiabilities,
    netEquity,
  };
}

function FinancialsPage() {
  const me = useMe();
  const role = me.data?.role;
  const [tab, setTab] = useState<Tab>("pnl");
  const [period, setPeriod] = useState<Period>(() => buildPeriod("month"));
  const [balanceScope, setBalanceScope] = useState<BalanceScope>("cumulative");
  const [realizationFiltered, setRealizationFiltered] = useState(false);

  const canView = role === "admin" || role === "staff";

  const allSalesQuery = useSales();
  const allExpensesQuery = useExpenses();
  const allRebatesQuery = useRebates();
  const allDistributionsQuery = useDistributions();
  const settingsQuery = useSettings();

  const sales = useMemo(() => (allSalesQuery.data ?? []) as SaleRecord[], [allSalesQuery.data]);
  const expenses = useMemo(
    () => (allExpensesQuery.data ?? []) as ExpenseRecord[],
    [allExpensesQuery.data],
  );
  const rebates = useMemo(
    () => (allRebatesQuery.data ?? []) as RebateRecord[],
    [allRebatesQuery.data],
  );
  const distributions = useMemo(
    () => (allDistributionsQuery.data ?? []) as DistributionRecord[],
    [allDistributionsQuery.data],
  );
  const settings = settingsQuery.data as SettingsRecord;

  const loading =
    allSalesQuery.isLoading ||
    allExpensesQuery.isLoading ||
    allRebatesQuery.isLoading ||
    allDistributionsQuery.isLoading;

  const pnlCalc = useMemo(
    () => computePnlMetrics(sales, expenses, rebates, period.from, period.to),
    [sales, expenses, rebates, period.from, period.to],
  );

  const balanceCalc = useMemo(() => {
    const from = balanceScope === "period" ? period.from : undefined;
    return computeBalanceMetrics(
      sales,
      expenses,
      rebates,
      distributions,
      settings,
      from,
      period.to,
    );
  }, [sales, expenses, rebates, distributions, settings, balanceScope, period.from, period.to]);

  const handleExport = () => {
    if (tab === "pnl") {
      const rows: Array<Array<string | number | null>> = [
        ["PERIOD", `${period.label} (${period.from} to ${period.to})`, ""],
        ["", "", ""],
        ["REVENUE", "", ""],
        ["Gross sales revenue", "", pnlCalc.revenue],
        ["Cost of goods sold (COGS)", "", -pnlCalc.cogs],
        ["Gross profit", "", pnlCalc.grossProfit],
        ["Coca-Cola rebates received", "", pnlCalc.rebateTotal],
        ["Adjusted gross profit", "", pnlCalc.adjustedGrossProfit],
        ["", "", ""],
        ["OPERATING EXPENSES", "", ""],
        ...pnlCalc.expenseCategories.map(([cat, amt]): Array<string | number> => [cat, "", -amt]),
        ["Total operating expenses", "", -pnlCalc.totalOpex],
        ["", "", ""],
        ["NET PROFIT", "", pnlCalc.netProfit],
      ];
      exportCsv(`profit-loss-${period.from}-to-${period.to}.csv`, ["Section", "", "Amount"], rows);
      return;
    }

    if (tab === "balance") {
      const scopeLabel =
        balanceScope === "cumulative"
          ? `Cumulative as of ${period.to}`
          : `Period ${period.from} to ${period.to}`;
      const rows: Array<Array<string | number | null>> = [
        ["SCOPE", scopeLabel, ""],
        ["", "", ""],
        ["CASH INFLOWS", "", ""],
        ["Sales cash received", "", balanceCalc.totalSalesReceived],
        ["Coca-Cola rebates received", "", balanceCalc.rebatesReceived],
        ["Total cash inflows", "", balanceCalc.totalCashInflow],
        ["", "", ""],
        ["CASH OUTFLOWS", "", ""],
        ["Operating expenses paid", "", -balanceCalc.totalExpenses],
        ["Shareholder payouts disbursed", "", -balanceCalc.totalDisbursed],
        ["Total cash outflows", "", -balanceCalc.totalCashOutflow],
        ["Net cash position", "", balanceCalc.netCashPosition],
        ["", "", ""],
        ["ASSETS", "", ""],
        ["Cash at hand", "", balanceCalc.cashAtHand],
        ["Cash in bank", "", balanceCalc.cashInBank],
        ["Outstanding receivables", "", balanceCalc.outstandingReceivables],
        ["Inventory at cost", "", balanceCalc.inventoryValue],
        ["Total assets", "", balanceCalc.totalAssets],
        ["Total liabilities", "", balanceCalc.totalLiabilities],
        ["Net equity", "", balanceCalc.netEquity],
      ];
      exportCsv(`balance-sheet-${period.to}.csv`, ["Line item", "", "Amount"], rows);
      return;
    }

    const filteredSales = sales.filter(
      (s) => !s.is_voided && (!realizationFiltered || inRange(s.sale_date, period.from, period.to)),
    );
    exportCsv(
      "cash-realization.csv",
      ["Date", "Gross Invoiced", "Cash Received", "Outstanding"],
      filteredSales.map((s) => {
        const invoiced = Number(s.total_amount ?? 0);
        const received = Number(s.amount_paid ?? 0);
        return [s.sale_date, invoiced, received, invoiced - received];
      }),
    );
  };

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Financials" description="Restricted to admin and staff" />
        <Empty>You do not have access to view financial reports.</Empty>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financials"
        description={`${period.label} · ${formatDate(period.from)} – ${formatDate(period.to)}`}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <ExportButton onClick={handleExport} label="Export report" />
            <PeriodFilter period={period} onChange={setPeriod} />
          </div>
        }
      />

      {/* Tab switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule">
        <div className="flex items-center gap-1">
          <TabButton active={tab === "pnl"} onClick={() => setTab("pnl")}>
            Profit & Loss
          </TabButton>
          <TabButton active={tab === "balance"} onClick={() => setTab("balance")}>
            Balance Sheet
          </TabButton>
          <TabButton active={tab === "realization"} onClick={() => setTab("realization")}>
            Cash Realization
          </TabButton>
        </div>

        {tab === "balance" ? (
          <div className="flex items-center gap-1 pb-1.5 text-xs">
            <ScopePill
              active={balanceScope === "cumulative"}
              onClick={() => setBalanceScope("cumulative")}
            >
              As of {formatDate(period.to)}
            </ScopePill>
            <ScopePill active={balanceScope === "period"} onClick={() => setBalanceScope("period")}>
              Period activity only
            </ScopePill>
          </div>
        ) : null}

        {tab === "realization" ? (
          <div className="flex items-center gap-1 pb-1.5 text-xs">
            <ScopePill active={!realizationFiltered} onClick={() => setRealizationFiltered(false)}>
              All time
            </ScopePill>
            <ScopePill active={realizationFiltered} onClick={() => setRealizationFiltered(true)}>
              {period.label}
            </ScopePill>
          </div>
        ) : null}
      </div>

      {tab === "pnl" && (
        <ProfitAndLossView
          period={period}
          calc={pnlCalc}
          sales={sales}
          expenses={expenses}
          rebates={rebates}
          loading={loading}
        />
      )}

      {tab === "balance" && (
        <BalanceSheetView
          calc={balanceCalc}
          scope={balanceScope}
          period={period}
          loading={loading}
        />
      )}

      {tab === "realization" && (
        <RealizationTracker
          sales={
            realizationFiltered
              ? sales.filter((s) => inRange(s.sale_date, period.from, period.to))
              : sales
          }
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "border-b-2 px-4 py-2 text-sm font-medium transition-colors duration-200 ease-in-out",
        active
          ? "border-primary text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function ScopePill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "border px-2.5 py-1 transition-colors duration-150",
        active
          ? "border-ink bg-ink text-background font-medium"
          : "border-rule bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// 1. Profit & Loss (Period statement + historical summary)
// ---------------------------------------------------------------------------
function ProfitAndLossView({
  period,
  calc,
  sales,
  expenses,
  rebates,
  loading,
}: {
  period: Period;
  calc: ReturnType<typeof computePnlMetrics>;
  sales: SaleRecord[];
  expenses: ExpenseRecord[];
  rebates: RebateRecord[];
  loading: boolean;
}) {
  const currency = useCurrency();
  const prev = useMemo(() => previousPeriod(period), [period]);
  const prevCalc = useMemo(
    () => computePnlMetrics(sales, expenses, rebates, prev.from, prev.to),
    [sales, expenses, rebates, prev.from, prev.to],
  );

  const [expandRevenue, setExpandRevenue] = useState(true);
  const [expandExpenses, setExpandExpenses] = useState(true);
  const [summaryView, setSummaryView] = useState<"monthly" | "yearly">("monthly");

  const revenueRows: SectionRow[] = [
    { label: "Gross sales revenue", amount: calc.revenue, kind: "positive" },
    { label: "Cost of goods sold (COGS)", amount: -calc.cogs, kind: "negative" },
    { label: "Gross profit", amount: calc.grossProfit, kind: "subtotal" },
    {
      label: "Coca-Cola rebates received",
      amount: calc.rebateTotal,
      kind: "positive",
      indent: true,
    },
    { label: "Rebates pending", amount: calc.rebatePending, kind: "neutral", indent: true },
    { label: "Adjusted gross profit", amount: calc.adjustedGrossProfit, kind: "subtotal" },
  ];

  const expenseRows: SectionRow[] = [
    ...calc.expenseCategories.map(([cat, amt]): SectionRow => ({
      label: cat,
      amount: -amt,
      kind: "negative",
      indent: true,
    })),
    { label: "Total operating expenses", amount: -calc.totalOpex, kind: "subtotal" },
  ];

  // Multi-period overview calculations
  const now = new Date();
  const currentYear = now.getFullYear();
  const todayStart = now.toISOString().slice(0, 10);
  const monthStart = `${currentYear}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const yearStart = `${currentYear}-01-01`;

  const todayCalc = useMemo(
    () => computePnlMetrics(sales, expenses, rebates, todayStart, todayStart),
    [sales, expenses, rebates, todayStart],
  );
  const monthCalc = useMemo(
    () => computePnlMetrics(sales, expenses, rebates, monthStart, todayStart),
    [sales, expenses, rebates, monthStart, todayStart],
  );
  const yearCalc = useMemo(
    () => computePnlMetrics(sales, expenses, rebates, yearStart, todayStart),
    [sales, expenses, rebates, yearStart, todayStart],
  );

  const prevYearCalcs = useMemo(() => {
    const years = new Set<number>();
    for (const s of sales) {
      if (s.sale_date) years.add(Number(s.sale_date.slice(0, 4)));
    }
    for (const e of expenses) {
      if (e.date) years.add(Number(e.date.slice(0, 4)));
    }
    return Array.from(years)
      .filter((y) => y < currentYear)
      .sort((a, b) => b - a)
      .map((year) => ({
        year,
        ...computePnlMetrics(sales, expenses, rebates, `${year}-01-01`, `${year}-12-31`),
      }));
  }, [sales, expenses, rebates, currentYear]);

  const monthlySummary = useMemo(() => {
    const map = new Map<
      string,
      { revenue: number; cogs: number; expenses: number; rebates: number }
    >();
    for (const s of sales) {
      if (s.is_voided) continue;
      const mk = monthKey(s.sale_date);
      const entry = map.get(mk) ?? { revenue: 0, cogs: 0, expenses: 0, rebates: 0 };
      entry.revenue += Number(s.total_amount ?? 0);
      entry.cogs += Number(s.total_cost ?? 0);
      map.set(mk, entry);
    }
    for (const e of expenses) {
      const mk = monthKey(e.date);
      const entry = map.get(mk) ?? { revenue: 0, cogs: 0, expenses: 0, rebates: 0 };
      entry.expenses += Number(e.amount ?? 0);
      map.set(mk, entry);
    }
    for (const r of rebates) {
      if (r.status !== "received") continue;
      const mk = monthKey(r.rebate_month);
      const entry = map.get(mk) ?? { revenue: 0, cogs: 0, expenses: 0, rebates: 0 };
      entry.rebates += Number(r.amount ?? 0);
      map.set(mk, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 12)
      .map(([mk, data]) => ({
        key: mk,
        label: monthLabel(mk),
        ...data,
        netProfit: data.revenue - data.cogs + data.rebates - data.expenses,
      }));
  }, [sales, expenses, rebates]);

  const yearlySummary = useMemo(() => {
    const map = new Map<
      number,
      { revenue: number; cogs: number; expenses: number; rebates: number }
    >();
    for (const s of sales) {
      if (s.is_voided) continue;
      const y = Number(s.sale_date?.slice(0, 4) ?? 0);
      if (!y) continue;
      const entry = map.get(y) ?? { revenue: 0, cogs: 0, expenses: 0, rebates: 0 };
      entry.revenue += Number(s.total_amount ?? 0);
      entry.cogs += Number(s.total_cost ?? 0);
      map.set(y, entry);
    }
    for (const e of expenses) {
      const y = Number(e.date?.slice(0, 4) ?? 0);
      if (!y) continue;
      const entry = map.get(y) ?? { revenue: 0, cogs: 0, expenses: 0, rebates: 0 };
      entry.expenses += Number(e.amount ?? 0);
      map.set(y, entry);
    }
    for (const r of rebates) {
      if (r.status !== "received") continue;
      const y = Number(r.rebate_month?.slice(0, 4) ?? 0);
      if (!y) continue;
      const entry = map.get(y) ?? { revenue: 0, cogs: 0, expenses: 0, rebates: 0 };
      entry.rebates += Number(r.amount ?? 0);
      map.set(y, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, data]) => ({
        key: String(year),
        label: String(year),
        ...data,
        netProfit: data.revenue - data.cogs + data.rebates - data.expenses,
      }));
  }, [sales, expenses, rebates]);

  const summaryRows = summaryView === "monthly" ? monthlySummary : yearlySummary;

  return (
    <div className="space-y-6">
      {/* Headline KPI cards */}
      <div
        className={cn(
          "grid gap-px bg-rule transition-all duration-300 ease-in-out sm:grid-cols-2 xl:grid-cols-4",
          loading && "opacity-60",
        )}
      >
        <HeadlineCard
          label="Gross revenue"
          value={calc.revenue}
          delta={calc.revenue - prevCalc.revenue}
          icon="up"
        />
        <HeadlineCard
          label="Adjusted gross profit"
          value={calc.adjustedGrossProfit}
          delta={calc.adjustedGrossProfit - prevCalc.adjustedGrossProfit}
          icon={calc.adjustedGrossProfit >= 0 ? "up" : "down"}
        />
        <HeadlineCard
          label="Total expenses"
          value={calc.totalOpex}
          delta={calc.totalOpex - prevCalc.totalOpex}
          icon="down"
        />
        <HeadlineCard
          label="Net profit"
          value={calc.netProfit}
          delta={calc.netProfit - prevCalc.netProfit}
          icon={calc.netProfit >= 0 ? "up" : "down"}
          emphasize
        />
      </div>

      {/* P&L Statement */}
      <div className={cn("transition-all duration-300 ease-in-out", loading && "opacity-60")}>
        <Sheet title={`Statement of profit & loss — ${period.label}`}>
          <div className="border-b border-rule">
            <SectionHeader
              label="Revenue"
              expanded={expandRevenue}
              onToggle={() => setExpandRevenue((v) => !v)}
            />
            <div
              className={cn(
                "overflow-hidden transition-all duration-300 ease-in-out",
                expandRevenue ? "max-h-[2000px]" : "max-h-0",
              )}
            >
              <div className="overflow-x-auto">
                <table className="ledger">
                  <tbody>
                    {revenueRows.map((row, i) => (
                      <StatementRow key={i} row={row} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="border-b border-rule">
            <SectionHeader
              label="Operating expenses"
              expanded={expandExpenses}
              onToggle={() => setExpandExpenses((v) => !v)}
            />
            <div
              className={cn(
                "overflow-hidden transition-all duration-300 ease-in-out",
                expandExpenses ? "max-h-[2000px]" : "max-h-0",
              )}
            >
              {expenseRows.length > 1 ? (
                <div className="overflow-x-auto">
                  <table className="ledger">
                    <tbody>
                      {expenseRows.map((row, i) => (
                        <StatementRow key={i} row={row} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No operating expenses recorded in this period.</Empty>
              )}
            </div>
          </div>

          <div className="bg-ink/[0.03]">
            <table className="ledger">
              <tbody>
                <tr className="transition-colors duration-200 ease-in-out">
                  <td className="py-4 font-serif text-base font-semibold">Net profit</td>
                  <td className="col-num py-4">
                    <span
                      className={cn(
                        "num font-mono text-lg font-semibold tracking-tight tabular-nums",
                        calc.netProfit >= 0 ? "text-positive" : "text-primary",
                      )}
                    >
                      {formatMoneySigned(calc.netProfit, currency)}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Sheet>
      </div>

      {/* Period breakdown */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Sheet title="Revenue breakdown">
          <div className="overflow-x-auto">
            <table className="ledger">
              <tbody>
                <tr className="transition-colors duration-200 ease-in-out">
                  <td>Sales transactions</td>
                  <td className="col-num">{formatNumber(calc.salesCount)}</td>
                  <td className="col-num">
                    <Money value={calc.revenue} />
                  </td>
                </tr>
                <tr className="transition-colors duration-200 ease-in-out">
                  <td>Cost of goods sold</td>
                  <td className="col-num text-muted-foreground">
                    ({formatNumber(calc.salesCount)})
                  </td>
                  <td className="col-num">
                    <Money value={calc.cogs} tone="negative" />
                  </td>
                </tr>
                <tr className="transition-colors duration-200 ease-in-out">
                  <td className="font-medium">Gross profit</td>
                  <td className="col-num text-muted-foreground">
                    {formatPercent(calc.revenue > 0 ? (calc.grossProfit / calc.revenue) * 100 : 0)}{" "}
                    margin
                  </td>
                  <td className="col-num">
                    <Money value={calc.grossProfit} tone="auto" />
                  </td>
                </tr>
                <tr className="transition-colors duration-200 ease-in-out">
                  <td>Coca-Cola rebates</td>
                  <td className="col-num">{formatNumber(calc.rebateCount)}</td>
                  <td className="col-num">
                    <Money value={calc.rebateTotal} tone="positive" />
                  </td>
                </tr>
                <tr className="transition-colors duration-200 ease-in-out">
                  <td className="font-medium">Adjusted gross profit</td>
                  <td className="col-num text-muted-foreground">
                    {formatPercent(
                      calc.revenue > 0 ? (calc.adjustedGrossProfit / calc.revenue) * 100 : 0,
                    )}{" "}
                    margin
                  </td>
                  <td className="col-num">
                    <Money value={calc.adjustedGrossProfit} tone="auto" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Sheet>

        <Sheet title="Expense breakdown">
          {calc.expenseCategories.length === 0 ? (
            <Empty>No expenses in this period.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="ledger">
                <tbody>
                  {calc.expenseCategories.map(([cat, amt]) => {
                    const pct = calc.totalOpex > 0 ? (amt / calc.totalOpex) * 100 : 0;
                    return (
                      <tr key={cat} className="transition-colors duration-200 ease-in-out">
                        <td>
                          <Tag tone="neutral">{cat}</Tag>
                        </td>
                        <td className="col-num text-muted-foreground">{formatPercent(pct)}</td>
                        <td className="col-num">
                          <Money value={amt} tone="negative" />
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="transition-colors duration-200 ease-in-out">
                    <td className="font-medium">Total</td>
                    <td className="col-num text-muted-foreground">100%</td>
                    <td className="col-num">
                      <Money value={calc.totalOpex} tone="negative" />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </Sheet>
      </div>

      {/* Multi-period summary */}
      <div className="space-y-4 pt-2">
        <div className="grid gap-px bg-rule sm:grid-cols-2 xl:grid-cols-4">
          <PeriodCard label="Today" calc={todayCalc} currency={currency} />
          <PeriodCard label="This month" calc={monthCalc} currency={currency} />
          <PeriodCard label="This year" calc={yearCalc} currency={currency} />
          <div className="sheet border-l-2 border-l-ink px-4 py-3.5">
            <span className="stat-label">Previous years</span>
            {prevYearCalcs.length === 0 ? (
              <div className="num mt-1.5 font-mono text-xl font-medium tabular-nums text-muted-foreground">
                —
              </div>
            ) : (
              <div className="mt-1.5 space-y-1">
                {prevYearCalcs.map((y) => (
                  <div key={y.year} className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">{y.year}</span>
                    <span
                      className={cn(
                        "num font-mono text-sm font-medium tabular-nums",
                        y.netProfit >= 0 ? "text-positive" : "text-primary",
                      )}
                    >
                      {formatMoney(y.netProfit, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <Sheet
          title={summaryView === "monthly" ? "Monthly P&L summary" : "Yearly P&L summary"}
          action={
            <div className="flex items-center gap-1 text-xs">
              <ScopePill
                active={summaryView === "monthly"}
                onClick={() => setSummaryView("monthly")}
              >
                Monthly (last 12)
              </ScopePill>
              <ScopePill active={summaryView === "yearly"} onClick={() => setSummaryView("yearly")}>
                Yearly
              </ScopePill>
            </div>
          }
        >
          {summaryRows.length === 0 ? (
            <Empty>No sales data recorded yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="ledger">
                <thead>
                  <tr>
                    <th>{summaryView === "monthly" ? "Month" : "Year"}</th>
                    <th className="col-num">Revenue</th>
                    <th className="col-num">COGS</th>
                    <th className="col-num">Expenses</th>
                    <th className="col-num">Rebates</th>
                    <th className="col-num">Net profit</th>
                  </tr>
                </thead>
                <tbody>
                  {summaryRows.map((row) => (
                    <tr key={row.key} className="transition-colors duration-200 ease-in-out">
                      <td className="font-medium whitespace-nowrap">{row.label}</td>
                      <td className="col-num">
                        <Money value={row.revenue} />
                      </td>
                      <td className="col-num">
                        <Money value={row.cogs} tone="negative" />
                      </td>
                      <td className="col-num">
                        <Money value={row.expenses} tone="negative" />
                      </td>
                      <td className="col-num">
                        <Money value={row.rebates} tone="positive" />
                      </td>
                      <td className="col-num">
                        <Money value={row.netProfit} tone="auto" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Sheet>
      </div>

      <p className="text-xs text-muted-foreground">
        Figures reflect {formatNumber(calc.salesCount)} sales, {formatNumber(calc.expenseCount)}{" "}
        expenses and {formatNumber(calc.rebateCount)} rebates for {period.label.toLowerCase()}.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Balance Sheet
// ---------------------------------------------------------------------------
function BalanceSheetView({
  calc,
  scope,
  period,
  loading,
}: {
  calc: ReturnType<typeof computeBalanceMetrics>;
  scope: BalanceScope;
  period: Period;
  loading: boolean;
}) {
  const currency = useCurrency();

  return (
    <div
      className={cn("space-y-6 transition-all duration-300 ease-in-out", loading && "opacity-60")}
    >
      <div className="grid gap-px bg-rule sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={scope === "cumulative" ? "Net cash flow" : "Period net cash flow"}
          value={<Money value={calc.netCashPosition} tone="auto" />}
          tone={calc.netCashPosition >= 0 ? "positive" : "primary"}
        />
        <div className="sheet border-l-2 border-l-ink px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Wallet className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="stat-label">
              {scope === "cumulative" ? "Cash at hand" : "Cash at hand change"}
            </span>
          </div>
          <div className="num mt-1.5 font-mono text-xl font-medium tabular-nums">
            {formatMoney(calc.cashAtHand, currency)}
          </div>
        </div>
        <div className="sheet border-l-2 border-l-ink px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Banknote className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="stat-label">Cash in bank</span>
          </div>
          <div className="num mt-1.5 font-mono text-xl font-medium tabular-nums">
            {formatMoney(calc.cashInBank, currency)}
          </div>
        </div>
        <StatCard
          label="Outstanding receivables"
          value={<Money value={calc.outstandingReceivables} />}
          tone={calc.outstandingReceivables > 0 ? "warning" : undefined}
        />
      </div>

      <Sheet
        title={
          scope === "cumulative"
            ? `Cash position calculation (as of ${formatDate(period.to)})`
            : `Cash position movement (${formatDate(period.from)} – ${formatDate(period.to)})`
        }
      >
        <div className="overflow-x-auto">
          <table className="ledger">
            <thead>
              <tr>
                <th>Cash inflows</th>
                <th className="col-num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <SimpleRow
                label="Sales cash received (amount_paid)"
                amount={calc.totalSalesReceived}
                kind="positive"
              />
              <SimpleRow
                label="Coca-Cola rebates received"
                amount={calc.rebatesReceived}
                kind="positive"
              />
              <tr className="border-t border-rule bg-ink/[0.02] transition-colors duration-200 ease-in-out">
                <td className="font-medium">Total cash inflows</td>
                <td className="col-num">
                  <Money value={calc.totalCashInflow} tone="positive" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="border-t border-rule" />
        <div className="overflow-x-auto">
          <table className="ledger">
            <thead>
              <tr>
                <th>Cash outflows</th>
                <th className="col-num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <SimpleRow
                label="Operating expenses paid"
                amount={-calc.totalExpenses}
                kind="negative"
              />
              <SimpleRow
                label="Shareholder payouts disbursed"
                amount={-calc.totalDisbursed}
                kind="negative"
              />
              <tr className="border-t border-rule bg-ink/[0.02] transition-colors duration-200 ease-in-out">
                <td className="font-medium">Total cash outflows</td>
                <td className="col-num">
                  <Money value={calc.totalCashOutflow} tone="negative" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="border-t-2 border-ink bg-ink/[0.04]">
          <table className="ledger">
            <tbody>
              <tr className="transition-colors duration-200 ease-in-out">
                <td className="py-3.5 font-serif text-base font-semibold">Net cash position</td>
                <td className="col-num py-3.5">
                  <span
                    className={cn(
                      "num font-mono text-lg font-semibold tabular-nums",
                      calc.netCashPosition >= 0 ? "text-positive" : "text-primary",
                    )}
                  >
                    {formatMoney(calc.netCashPosition, currency)}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Sheet>

      <div className="grid gap-6 lg:grid-cols-2">
        <Sheet title="Assets">
          <div className="overflow-x-auto">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Line item</th>
                  <th className="col-num">Amount</th>
                </tr>
              </thead>
              <tbody>
                <SimpleRow label="Cash at hand" amount={calc.cashAtHand} kind="positive" />
                <SimpleRow label="Cash in bank" amount={calc.cashInBank} kind="positive" />
                <SimpleRow
                  label="Outstanding receivables"
                  amount={calc.outstandingReceivables}
                  kind="neutral"
                />
                <SimpleRow label="Inventory at cost" amount={calc.inventoryValue} kind="neutral" />
                <tr className="border-t-2 border-ink bg-ink/[0.04] transition-colors duration-200 ease-in-out">
                  <td className="font-serif font-semibold">Total assets</td>
                  <td className="col-num font-mono font-semibold tabular-nums">
                    {formatMoney(calc.totalAssets, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Sheet>

        <Sheet title="Liabilities & equity">
          <div className="overflow-x-auto">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Line item</th>
                  <th className="col-num">Amount</th>
                </tr>
              </thead>
              <tbody>
                <SimpleRow label="Accounts payable" amount={0} kind="neutral" />
                <SimpleRow label="Shareholder capital accounts" amount={0} kind="neutral" />
                <tr className="border-t border-rule bg-ink/[0.02] transition-colors duration-200 ease-in-out">
                  <td className="font-medium">Total liabilities</td>
                  <td className="col-num">
                    <Money value={calc.totalLiabilities} />
                  </td>
                </tr>
                <tr className="border-t-2 border-ink bg-ink/[0.04] transition-colors duration-200 ease-in-out">
                  <td className="font-serif font-semibold">Net equity (Assets - Liabilities)</td>
                  <td className="col-num font-mono font-semibold tabular-nums">
                    <span className={calc.netEquity >= 0 ? "text-positive" : "text-primary"}>
                      {formatMoney(calc.netEquity, currency)}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Sheet>
      </div>

      <p className="text-xs text-muted-foreground">
        {scope === "cumulative"
          ? "Cash position = Opening balances + (Received sales + Received rebates) - (Expenses + Shareholder payouts) up to the selected end date. Set opening balances in Settings."
          : "Showing net cash movement and receivables from transactions within the selected period only (excluding opening balances)."}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Revenue & Cash Realization Tracker
// ---------------------------------------------------------------------------
function RealizationTracker({ sales }: { sales: SaleRecord[] }) {
  const currency = useCurrency();

  const monthlyData = useMemo(() => {
    const map = new Map<string, { invoiced: number; received: number }>();
    for (const s of sales) {
      if (s.is_voided) continue;
      const mk = monthKey(s.sale_date);
      const entry = map.get(mk) ?? { invoiced: 0, received: 0 };
      entry.invoiced += Number(s.total_amount ?? 0);
      entry.received += Number(s.amount_paid ?? 0);
      map.set(mk, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([mk, data]) => ({
        monthKey: mk,
        label: monthLabel(mk),
        ...data,
        outstanding: data.invoiced - data.received,
        realizationPct: data.invoiced > 0 ? (data.received / data.invoiced) * 100 : 0,
      }));
  }, [sales]);

  const yearlyData = useMemo(() => {
    const map = new Map<number, { invoiced: number; received: number }>();
    for (const s of sales) {
      if (s.is_voided) continue;
      const y = Number(s.sale_date?.slice(0, 4) ?? 0);
      if (!y) continue;
      const entry = map.get(y) ?? { invoiced: 0, received: 0 };
      entry.invoiced += Number(s.total_amount ?? 0);
      entry.received += Number(s.amount_paid ?? 0);
      map.set(y, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([year, data]) => ({
        year,
        label: String(year),
        ...data,
        outstanding: data.invoiced - data.received,
        realizationPct: data.invoiced > 0 ? (data.received / data.invoiced) * 100 : 0,
      }));
  }, [sales]);

  const totals = useMemo(() => {
    const saleRows = sales.filter((s) => !s.is_voided);
    const totalInvoiced = saleRows.reduce((sum, s) => sum + Number(s.total_amount ?? 0), 0);
    const totalReceived = saleRows.reduce((sum, s) => sum + Number(s.amount_paid ?? 0), 0);
    const totalOutstanding = totalInvoiced - totalReceived;
    const overallPct = totalInvoiced > 0 ? (totalReceived / totalInvoiced) * 100 : 0;
    return { totalInvoiced, totalReceived, totalOutstanding, overallPct };
  }, [sales]);

  const [view, setView] = useState<"monthly" | "yearly">("yearly");
  const chartData = view === "monthly" ? monthlyData : yearlyData;
  const maxVal = Math.max(...chartData.map((d) => Math.max(d.invoiced, d.received)), 1);

  return (
    <div className="space-y-6">
      <div className="grid gap-px bg-rule sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Gross invoiced" value={<Money value={totals.totalInvoiced} />} />
        <StatCard
          label="Cash received"
          value={<Money value={totals.totalReceived} />}
          tone="positive"
        />
        <StatCard
          label="Outstanding"
          value={<Money value={totals.totalOutstanding} />}
          tone={totals.totalOutstanding > 0 ? "warning" : undefined}
        />
        <div className="sheet border-l-2 border-l-ink px-4 py-3.5">
          <span className="stat-label">Realization rate</span>
          <div className="num mt-1.5 font-mono text-xl font-medium tabular-nums">
            {formatPercent(totals.overallPct, 1)}
          </div>
          <div className="mt-2 h-1.5 w-full bg-rule">
            <div
              className="h-full bg-positive transition-all duration-500 ease-in-out"
              style={{ width: `${Math.min(totals.overallPct, 100)}%` }}
            />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 border-b border-rule">
        <TabButton active={view === "yearly"} onClick={() => setView("yearly")}>
          Annual
        </TabButton>
        <TabButton active={view === "monthly"} onClick={() => setView("monthly")}>
          Monthly (last 12)
        </TabButton>
      </div>

      <Sheet
        title={
          view === "yearly"
            ? "Annual revenue vs. cash received"
            : "Monthly revenue vs. cash received"
        }
      >
        {chartData.length === 0 ? (
          <Empty>No sales data recorded yet.</Empty>
        ) : (
          <div className="space-y-3 px-4 py-6">
            {chartData.map((d) => (
              <div key={d.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">{d.label}</span>
                  <span className="num font-mono text-muted-foreground tabular-nums">
                    {formatPercent(d.realizationPct, 1)} realized
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <div
                      className="h-6 border border-accent/40 bg-accent/30 transition-all duration-500 ease-in-out"
                      style={{ width: `${(d.invoiced / maxVal) * 100}%` }}
                    >
                      <span className="num inline-block h-full px-2 font-mono text-[0.65rem] leading-6 text-foreground/70 tabular-nums">
                        {formatMoney(d.invoiced, currency, { decimals: 0 })}
                      </span>
                    </div>
                  </div>
                  <div className="flex-1">
                    <div
                      className="h-6 border border-positive/40 bg-positive/30 transition-all duration-500 ease-in-out"
                      style={{ width: `${(d.received / maxVal) * 100}%` }}
                    >
                      <span className="num inline-block h-full px-2 font-mono text-[0.65rem] leading-6 text-positive tabular-nums">
                        {formatMoney(d.received, currency, { decimals: 0 })}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            <div className="flex items-center gap-4 pt-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 border border-accent/40 bg-accent/30" />
                Gross invoiced
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 border border-positive/40 bg-positive/30" />
                Cash received
              </span>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet title="Realization breakdown">
        {chartData.length === 0 ? (
          <Empty>No sales data recorded yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="ledger">
              <thead>
                <tr>
                  <th>{view === "yearly" ? "Year" : "Month"}</th>
                  <th className="col-num">Gross invoiced</th>
                  <th className="col-num">Cash received</th>
                  <th className="col-num">Outstanding</th>
                  <th className="col-num">Realization %</th>
                </tr>
              </thead>
              <tbody>
                {chartData.map((d) => (
                  <tr key={d.label} className="transition-colors duration-200 ease-in-out">
                    <td className="font-medium whitespace-nowrap">{d.label}</td>
                    <td className="col-num">
                      <Money value={d.invoiced} />
                    </td>
                    <td className="col-num">
                      <Money value={d.received} tone="positive" />
                    </td>
                    <td className="col-num">
                      <Money value={d.outstanding} tone={d.outstanding > 0 ? "warning" : "muted"} />
                    </td>
                    <td className="col-num">
                      <span
                        className={cn(
                          "num font-mono font-medium tabular-nums",
                          d.realizationPct >= 90
                            ? "text-positive"
                            : d.realizationPct >= 70
                              ? "text-warning"
                              : "text-primary",
                        )}
                      >
                        {formatPercent(d.realizationPct, 1)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink">
                  <td className="font-serif font-semibold">Total</td>
                  <td className="col-num">
                    <Money value={totals.totalInvoiced} />
                  </td>
                  <td className="col-num">
                    <Money value={totals.totalReceived} tone="positive" />
                  </td>
                  <td className="col-num">
                    <Money value={totals.totalOutstanding} tone="warning" />
                  </td>
                  <td className="col-num font-mono font-semibold tabular-nums">
                    {formatPercent(totals.overallPct, 1)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Sheet>

      <p className="text-xs text-muted-foreground">
        Gross invoiced volume uses total_amount; cash received uses amount_paid. The gap represents
        outstanding receivables from partial payments and credit sales.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared display helpers
// ---------------------------------------------------------------------------
function formatMoneySigned(
  value: number,
  currency: { code: string; symbol: string } = { code: "NGN", symbol: "₦" },
): string {
  if (!isFinite(value)) return `${currency.symbol}0.00`;
  const abs = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 ? "-" : ""}${currency.symbol}${abs}`;
}

function HeadlineCard({
  label,
  value,
  delta,
  icon,
  emphasize,
}: {
  label: string;
  value: number;
  delta: number;
  icon: "up" | "down";
  emphasize?: boolean;
}) {
  const currency = useCurrency();
  const Icon = icon === "up" ? TrendingUp : TrendingDown;
  const deltaPositive = delta >= 0;
  return (
    <div
      className={cn(
        "sheet border-l-2 px-4 py-3.5 transition-all duration-200 ease-in-out",
        emphasize ? (value >= 0 ? "border-l-positive" : "border-l-primary") : "border-l-ink",
      )}
    >
      <div className="flex items-center justify-between">
        <span className="stat-label">{label}</span>
        <Icon
          className={cn(
            "h-3.5 w-3.5 transition-colors duration-200",
            icon === "up" ? "text-positive" : "text-primary",
          )}
        />
      </div>
      <div
        className={cn(
          "num mt-1.5 font-mono text-xl font-medium tracking-tight tabular-nums",
          emphasize && value < 0 && "text-primary",
          emphasize && value > 0 && "text-positive",
        )}
      >
        {formatMoneySigned(value, currency)}
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        {delta !== 0 ? (
          <>
            <span
              className={cn(
                "num font-mono text-xs tabular-nums transition-colors duration-200",
                deltaPositive ? "text-positive" : "text-primary",
              )}
            >
              {deltaPositive ? "+" : ""}
              {formatMoneySigned(delta, currency).replace(/^-/, "")}
            </span>
            <span className="text-xs text-muted-foreground">vs last period</span>
          </>
        ) : (
          <span className="num text-xs text-muted-foreground">—</span>
        )}
      </div>
    </div>
  );
}

function PeriodCard({
  label,
  calc,
  currency,
}: {
  label: string;
  calc: { revenue: number; netProfit: number };
  currency: { code: string; symbol: string };
}) {
  return (
    <div
      className={cn(
        "sheet border-l-2 px-4 py-3.5 transition-all duration-200 ease-in-out",
        calc.netProfit >= 0 ? "border-l-positive" : "border-l-primary",
      )}
    >
      <span className="stat-label">{label}</span>
      <div className="num mt-1.5 font-mono text-xl font-medium tabular-nums">
        {formatMoney(calc.netProfit, currency)}
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        {calc.netProfit >= 0 ? (
          <TrendingUp className="h-3 w-3 text-positive" />
        ) : (
          <TrendingDown className="h-3 w-3 text-primary" />
        )}
        <span className="text-xs text-muted-foreground">
          Rev: {formatMoney(calc.revenue, currency)}
        </span>
      </div>
    </div>
  );
}

function SectionHeader({
  label,
  expanded,
  onToggle,
}: {
  label: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors duration-200 ease-in-out hover:bg-ink/[0.02]"
    >
      {expanded ? (
        <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform duration-200" />
      ) : (
        <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform duration-200" />
      )}
      <span className="font-serif text-sm font-semibold uppercase tracking-wider">{label}</span>
    </button>
  );
}

function StatementRow({ row }: { row: SectionRow }) {
  const currency = useCurrency();
  const isSubtotal = row.kind === "subtotal";
  const isTotal = row.kind === "total";
  return (
    <tr
      className={cn(
        "transition-colors duration-200 ease-in-out",
        isSubtotal && "border-t border-rule bg-ink/[0.02]",
        isTotal && "border-t-2 border-ink bg-ink/[0.04]",
      )}
    >
      <td
        className={cn(
          row.indent && "pl-8",
          isSubtotal && "font-medium",
          isTotal && "font-serif font-semibold",
        )}
      >
        {row.label}
      </td>
      <td className="col-num">
        <span
          className={cn(
            "num font-mono tabular-nums",
            row.kind === "positive" && "text-positive",
            row.kind === "negative" && "text-primary",
            row.kind === "neutral" && "text-muted-foreground",
            isSubtotal && "font-medium",
            isTotal && "text-base font-semibold",
          )}
        >
          {formatMoneySigned(row.amount, currency)}
        </span>
      </td>
    </tr>
  );
}

function SimpleRow({
  label,
  amount,
  kind,
}: {
  label: string;
  amount: number;
  kind: "positive" | "negative" | "neutral";
}) {
  const tone = kind === "positive" ? "positive" : kind === "negative" ? "negative" : "muted";
  return (
    <tr className="transition-colors duration-200 ease-in-out">
      <td>{label}</td>
      <td className="col-num">
        <Money value={amount} tone={tone} />
      </td>
    </tr>
  );
}
