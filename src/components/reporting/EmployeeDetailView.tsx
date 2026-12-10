"use client";
import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Button from "../ui/button/Button";
import { Table, TableHeader, TableBody, TableRow, TableCell } from "../ui/table";
import { useEmployeeReport, type DayCharge } from "@/hooks/useEmployeeReport";
import { toast } from "@/lib/notify";
import { WorktimeRow } from "@/components/reporting/types";
import { toLocalDateString } from "@/lib/reporting";
import { formatHours } from "@/lib/hours";
import { readRange, rangeQuery } from "@/lib/rangeParams";
import DateInput from "@/components/form/DateInput";

import { currency } from "@/lib/payrollConfig";
import { locale, t } from "@/lib/i18n";
interface EmployeeDetailViewProps {
  empId: string;
}

type Tab = "advance" | "payroll";

const EmployeeDetailContent: React.FC<EmployeeDetailViewProps> = ({ empId }) => {
  const params = useSearchParams();
  const urlRange = readRange(params); // week / month the user was looking at
  const from = params.get("from"); // which list page the user came from

  const initialTab: Tab = params.get("tab") === "payroll" ? "payroll" : "advance";
  const [tab, setTab] = useState<Tab>(initialTab);

  // The report opens directly on the week / month selected on the list page (one load, no race)
  const { employee, loadingEmployee, week, month, setDayCharge } = useEmployeeReport(empId, {
    week: initialTab === "advance" ? urlRange : undefined,
    month: initialTab === "payroll" ? urlRange : undefined,
  });

  // "Back" returns to the page the user came from, on the same week / month
  const backHref =
    from === "weekly-advances" || from === "monthly-payroll"
      ? `/reporting/${from}${urlRange ? `?${rangeQuery(urlRange)}` : ""}`
      : "/reporting/overview";
  const backLabel =
    from === "weekly-advances"
      ? "← Back to Weekly Advances"
      : from === "monthly-payroll"
      ? "← Back to Monthly Payroll"
      : "← Back to Overview";

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href={backHref} className="text-sm text-brand-500 hover:text-brand-600">
          {backLabel}
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white">
          {loadingEmployee
            ? t("Loading…")
            : employee
            ? `${employee.FirstName} ${employee.LastName}`
            : `Employee #${empId}`}
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">{t("Payroll & attendance detail.")}</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 rounded-xl border border-gray-200 bg-gray-50 p-1 dark:border-gray-800 dark:bg-white/[0.03] w-fit">
        <TabButton active={tab === "advance"} onClick={() => setTab("advance")}>
          {t("Weekly Advance")}
        </TabButton>
        <TabButton active={tab === "payroll"} onClick={() => setTab("payroll")}>
          {t("Monthly Payroll")}
        </TabButton>
      </div>

      {tab === "advance" ? (
        <WeeklyAdvanceTab week={week} onSaveCharge={setDayCharge} />
      ) : (
        <MonthlyPayrollTab month={month} onSaveCharge={setDayCharge} />
      )}
    </div>
  );
};

// useSearchParams needs a Suspense boundary for production builds
const EmployeeDetailView: React.FC<EmployeeDetailViewProps> = (props) => (
  <Suspense fallback={null}>
    <EmployeeDetailContent {...props} />
  </Suspense>
);

const TabButton: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({
  active,
  onClick,
  children,
}) => (
  <button
    onClick={onClick}
    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
      active
        ? "bg-white text-brand-600 shadow-theme-xs dark:bg-gray-800 dark:text-brand-400"
        : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
    }`}
  >
    {children}
  </button>
);

// ═══════════════════════════════════════════════════════════════════════════
// WEEKLY ADVANCE TAB
// ═══════════════════════════════════════════════════════════════════════════

const WeeklyAdvanceTab: React.FC<{ week: ReturnType<typeof useEmployeeReport>["week"]; onSaveCharge: SetCharge }> = ({
  week,
  onSaveCharge,
}) => {
  const [customStart, setCustomStart] = useState(week.range.start);

  // Keep the date field in sync when the range is set from the URL
  useEffect(() => {
    setCustomStart(week.range.start);
  }, [week.range.start]);

  const handleWeekChange = (start: string) => {
    const startDate = new Date(`${start}T00:00:00`); // local midnight, not UTC
    const end = new Date(startDate);
    end.setDate(startDate.getDate() + 6);
    week.setRange({ start, end: toLocalDateString(end) });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-gray-500 dark:text-gray-400">{t("Week starting")}</label>
          <DateInput
            value={customStart}
            onChange={(val) => {
              setCustomStart(val);
              // Only load complete, valid dates: a half-typed date would load a broken range
              if (/^\d{4}-\d{2}-\d{2}$/.test(val) && !isNaN(new Date(`${val}T00:00:00`).getTime())) {
                handleWeekChange(val);
              }
            }}
          />
        </div>
        <div className="text-sm text-gray-500 dark:text-gray-400">
          {week.range.start} → {week.range.end}
        </div>
      </div>

      {week.error && (
        <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">
          {week.error}
        </div>
      )}
      {week.loading && <div className="text-sm text-gray-500 dark:text-gray-400">{t("Loading…")}</div>}

      {/* The headline advance offer card */}
      <div className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50 to-white p-6 dark:border-brand-900 dark:from-brand-500/10 dark:to-transparent">
        <div className="text-sm text-gray-500 dark:text-gray-400">{t("Advance Offer This Week")}</div>
        <div className="mt-1 text-3xl font-bold text-brand-600 dark:text-brand-400">
          {week.advanceOffer.toFixed(2)} {currency()}
        </div>
        <div className="mt-1 text-xs text-gray-400">
          {t("(hours × hourly rate − consumption) × weekly advance %")}
        </div>

        <div className="mt-4 flex items-center gap-3">
          {week.advanceGiven ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1.5 text-sm font-medium text-green-700 dark:bg-green-500/10 dark:text-green-400">
                ✓ Advance given for this week
              </span>
              <button
                onClick={week.revokeAdvance}
                disabled={week.isLoadingAdvance}
                className="text-sm font-medium text-red-500 hover:text-red-600"
              >
                {t("Undo")}
              </button>
            </>
          ) : (
            <Button
              size="md"
              variant="primary"
              onClick={week.giveAdvance}
              disabled={week.isLoadingAdvance || week.savingAdvance || week.advanceOffer <= 0}
            >
              {t("Give Advance")}
            </Button>
          )}
        </div>
      </div>

      {/* Supporting numbers */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SummaryCard label="Hours This Week" value={formatHours(week.hours)} />
        <SummaryCard label="Consumption" value={`${week.consommation.toFixed(2)} ${currency()}`} />
      </div>

      {/* Day-by-day context */}
      <DayTable rows={week.rows} onSaveCharge={onSaveCharge} />
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
// MONTHLY PAYROLL TAB
// ═══════════════════════════════════════════════════════════════════════════

const MonthlyPayrollTab: React.FC<{ month: ReturnType<typeof useEmployeeReport>["month"]; onSaveCharge: SetCharge }> = ({
  month,
  onSaveCharge,
}) => {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="text-sm text-gray-500 dark:text-gray-400">
          Pay period: <strong className="text-gray-700 dark:text-gray-300">{month.range.start} → {month.range.end}</strong>
        </div>
      </div>

      {month.error && (
        <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">
          {month.error}
        </div>
      )}
      {month.loading && <div className="text-sm text-gray-500 dark:text-gray-400">{t("Loading…")}</div>}

      {/* Net payout — the headline number */}
      <div className="rounded-2xl border border-green-200 bg-gradient-to-br from-green-50 to-white p-6 dark:border-green-900 dark:from-green-500/10 dark:to-transparent">
        <div className="text-sm text-gray-500 dark:text-gray-400">{t("Net Payout (Take-Home)")}</div>
        <div className="mt-1 text-3xl font-bold text-green-600 dark:text-green-400">
          {month.payout.net.toFixed(2)} {currency()}
        </div>
        <div className="mt-1 text-xs text-gray-400">
          {t("gross − penalties − consumption − advances given this month + bonuses")}
        </div>
      </div>

      {/* Breakdown */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Gross Salary" value={`${month.payout.brut.toFixed(2)} ${currency()}`} />
        <SummaryCard label="Total Hours" value={formatHours(month.hours)} />
        <SummaryCard label="Penalties" value={`${month.penalties.toFixed(2)} ${currency()}`} negative />
        <SummaryCard label="Consumption" value={`${month.consommation.toFixed(2)} ${currency()}`} negative />
        <SummaryCard label="Advances Deducted" value={`${month.advancesTotal.toFixed(2)} ${currency()}`} negative />
        <SummaryCard label="Bonuses" value={`${month.bonusesTotal.toFixed(2)} ${currency()}`} />
        <SummaryCard label="Absences" value={`${month.absences}`} />
        <SummaryCard label="Late Minutes" value={`${month.lateMinutes} min`} />
      </div>

      {/* Advances breakdown — auditable list of what was deducted and why */}
      {month.advancesList.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <h3 className="mb-3 text-sm font-semibold text-gray-700 dark:text-gray-300">{t("Advances Deducted This Month")}</h3>
          <ul className="flex flex-col gap-2">
            {month.advancesList.map((a, idx) => (
              <li key={idx} className="flex items-center justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400">{a.date}</span>
                <span className="font-medium text-gray-800 dark:text-white">{a.amount.toFixed(2)} {currency()}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Day-by-day */}
      <DayTable rows={month.rows} onSaveCharge={onSaveCharge} />
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
// Shared pieces
// ═══════════════════════════════════════════════════════════════════════════

type SetCharge = (row: WorktimeRow, charge: DayCharge, amount: number) => Promise<boolean>;

/**
 * A day's penalty or consumption. Clicking the amount turns it into a field, so a past day's amount
 * can be corrected from the report: Enter or clicking away saves, Escape cancels, 0 removes it.
 * A day with no record (nothing clocked) has nothing to change and shows the amount alone.
 */
const ChargeCell: React.FC<{ row: WorktimeRow; charge: DayCharge; onSave: SetCharge }> = ({ row, charge, onSave }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false); // Enter then the blur that follows must save once
  const amount = charge === "penalty" ? row.penalty : row.consommation;
  const what = charge === "penalty" ? t("penalty") : t("consumption");
  const cellClass = "p-3 text-center text-sm text-gray-600 dark:text-gray-400";

  if (!row.id) return <TableCell className={cellClass}>{amount}</TableCell>;

  const save = async () => {
    if (draft === null || inFlight.current) return;
    const text = draft.trim().replace(",", ".");
    const next = text === "" ? 0 : Number(text);
    if (!Number.isFinite(next) || next < 0) {
      toast.error(t("Enter an amount of 0 or more."));
      return;
    }
    if (next === amount) {
      setDraft(null);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    const ok = await onSave(row, charge, next);
    inFlight.current = false;
    setSaving(false);
    if (ok) setDraft(null); // on failure the field stays open to correct or cancel
  };

  return (
    <TableCell className={cellClass}>
      {draft === null ? (
        <button
          type="button"
          onClick={() => setDraft(String(amount))}
          aria-label={t("Change the {what} of {date}", { what, date: row.work_date })}
          title={t("Click to change")}
          className="min-w-10 rounded border-b border-dashed border-gray-300 px-2 py-0.5 hover:bg-brand-50 hover:text-brand-600 dark:border-gray-600 dark:hover:bg-brand-500/10"
        >
          {amount}
        </button>
      ) : (
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          autoFocus
          value={draft}
          disabled={saving}
          aria-label={t("The {what} of {date}", { what, date: row.work_date })}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") setDraft(null);
          }}
          className="w-24 rounded-lg border border-brand-300 bg-white px-2 py-1 text-center text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50 dark:border-brand-700 dark:bg-gray-900 dark:text-gray-200"
        />
      )}
    </TableCell>
  );
};

const DayTable: React.FC<{ rows: WorktimeRow[]; onSaveCharge: SetCharge }> = ({ rows, onSaveCharge }) => {
  const headers = ["Date", "Hours", "Late (min)", "Overtime", "Penalty", "Consumption", "Absent"];
  return (
    <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800">
      <Table className="min-w-full">
        <TableHeader className="bg-gray-50 dark:bg-gray-800/60">
          <TableRow>
            {headers.map((h) => (
              <TableCell key={h} isHeader className="p-3 text-center text-sm font-semibold text-gray-700 dark:text-gray-300">
                {t(h)}
              </TableCell>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? (
            rows.map((r, idx) => {
              const dateObj = r.work_date ? new Date(`${r.work_date}T00:00:00`) : null;
              const weekday = dateObj ? dateObj.toLocaleDateString(locale(), { weekday: "short" }) : "";
              return (
                <TableRow key={idx} className={r.is_empty ? "bg-gray-50/60 dark:bg-white/[0.01]" : ""}>
                  <TableCell className="p-3 text-sm font-medium text-gray-700 dark:text-gray-300">
                    {r.work_date ? `${weekday}, ${r.work_date}` : t("Date unknown")}
                  </TableCell>
                  <TableCell className="p-3 text-center text-sm text-gray-600 dark:text-gray-400">
                    {r.work_hours ? `${r.work_hours}h` : "—"}
                  </TableCell>
                  <TableCell className="p-3 text-center text-sm text-gray-600 dark:text-gray-400">{r.late_minutes}</TableCell>
                  <TableCell className="p-3 text-center text-sm text-gray-600 dark:text-gray-400">{r.overtime_minutes}</TableCell>
                  <ChargeCell row={r} charge="penalty" onSave={onSaveCharge} />
                  <ChargeCell row={r} charge="consumption" onSave={onSaveCharge} />
                  <TableCell className={`p-3 text-center text-sm font-medium ${r.absent ? "text-red-500" : "text-gray-400"}`}>
                    {r.absent ? "Yes" : ""}
                    {r.absent && r.absent_comment ? (
                      <div className="mt-0.5 text-xs italic text-gray-400">{r.absent_comment}</div>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })
          ) : (
            <TableRow key="empty">
              <TableCell className="p-6 text-center text-sm text-gray-400">{t("No data available")}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
};

const SummaryCard: React.FC<{ label: string; value: string; negative?: boolean }> = ({ label, value, negative }) => {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 text-center dark:border-gray-800 dark:bg-white/[0.03]">
      <div className="text-xs text-gray-500 dark:text-gray-400">{t(label)}</div>
      <div className={`mt-1 text-xl font-bold ${negative ? "text-red-500" : "text-gray-800 dark:text-white"}`}>{value}</div>
    </div>
  );
};

export default EmployeeDetailView;