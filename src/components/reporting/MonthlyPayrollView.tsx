"use client";
import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Table, TableHeader, TableBody, TableRow, TableCell } from "../ui/table";
import RangePicker from "./RangePicker";
import MonthClosingBar from "./MonthClosingBar";
import NetToPayModal from "./NetToPayModal";
import SalaryPaidModal, { shortDay } from "./SalaryPaidModal";
import { wholeMonthOf } from "@/lib/payrollApi";
import { useMonthlyPayrollList, MonthlyPayrollRow } from "@/hooks/useMonthlyPayrollList";
import { readRange, rangeQuery } from "@/lib/rangeParams";

import { currency } from "@/lib/payrollConfig";
import LoadError from "@/components/ui/feedback/LoadError";
import { t } from "@/lib/i18n";
import { formatHours } from "@/lib/hours";
const sumBy = (rows: MonthlyPayrollRow[], pick: (r: MonthlyPayrollRow) => unknown): number =>
  rows.reduce((acc, r) => acc + (Number(pick(r)) || 0), 0);

const MonthlyPayrollContent: React.FC = () => {
  const params = useSearchParams();
  // When coming back from an employee's details, reopen the same month
  const { range, setRange, reload, closed, payrollRows, totals, monthLabel, search, setSearch, loading, error } =
    useMonthlyPayrollList(readRange(params));
  // The employee whose net to pay is being changed
  const [editing, setEditing] = useState<MonthlyPayrollRow | null>(null);
  // The employee whose salary is being marked as given
  const [paying, setPaying] = useState<MonthlyPayrollRow | null>(null);
  const paidCount = payrollRows.filter((r) => r.payment).length;

  const closingMonth = wholeMonthOf(range);

  const headers = [
    "Employee",
    "Base Salary",
    "Hourly Rate",
    "Total Hours",
    "Total Advances",
    "Total Consumption",
    "Total Penalties",
    "Total Bonuses",
    `Gross Salary ${monthLabel}`,
    `Net Salary ${monthLabel}`,
    "Salary given",
    "",
  ];

  // Column totals (computed from the rows currently displayed, so they follow the search filter)
  const colTotals = {
    baseSalary: sumBy(payrollRows, (r) => r.baseSalary),
    hours: sumBy(payrollRows, (r) => r.hours),
    advances: sumBy(payrollRows, (r) => r.advancesDeducted),
    consommation: sumBy(payrollRows, (r) => r.consommation),
    penalties: sumBy(payrollRows, (r) => r.penalties),
    bonuses: sumBy(payrollRows, (r) => r.bonuses),
    brut: sumBy(payrollRows, (r) => r.brut),
    // What is paid, the managers' amounts included
    net: sumBy(payrollRows, (r) => r.netToPay),
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-800 dark:text-white">{t("Monthly Payroll")}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {t("Net payout for every employee for the selected pay period.")}
        </p>
      </div>

      <RangePicker mode="month" range={range} onApply={setRange} />

      {/* Closed or open, and the admin's button to close or reopen (whole months only) */}
      {closingMonth && <MonthClosingBar month={closingMonth} onChanged={() => setRange(range)} />}

      <div className="flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("Search employee…")}
          className="w-56 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
        />

        <div className="ml-auto flex flex-wrap gap-3">
          <TotalPill label="Total Gross" value={`${totals.totalBrut} ${currency()}`} />
          <TotalPill label="Total Advances" value={`${totals.totalAdvances} ${currency()}`} negative />
          <TotalPill label="Total Net Payout" value={`${totals.totalNet} ${currency()}`} highlight />
          <TotalPill label="Salaries given" value={`${paidCount} / ${payrollRows.length}`} />
        </div>
      </div>

      {error && (
        <LoadError title="Couldn't load the payroll" message={error} onRetry={() => setRange(range)} />
      )}
      {loading && <div className="text-sm text-gray-500 dark:text-gray-400">{t("Loading…")}</div>}

      {/* Table has its own horizontal scrollbar, scoped to just the table.
          Full words, full numbers, sticky employee column so you never lose
          track of which row you're reading while scrolling. */}
      <div className="w-full max-w-full overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800">
        <Table className="w-max">
          <TableHeader className="bg-[#2563a0]">
            <TableRow>
              {headers.map((h, idx) => (
                <TableCell
                  key={`${h}-${idx}`}
                  isHeader
                  className={`whitespace-nowrap p-3 text-center text-xs font-bold uppercase tracking-wide text-white ${
                    idx === 0 ? "sticky left-0 z-20 bg-[#2563a0] text-left" : ""
                  }`}
                >
                  {t(h)}
                </TableCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {payrollRows.length ? (
              <>
                {payrollRows.map((r: MonthlyPayrollRow) => (
                  <TableRow key={r.empId}>
                    <TableCell className="sticky left-0 z-10 whitespace-nowrap bg-white p-3 text-sm font-medium text-gray-800 shadow-[2px_0_4px_rgba(0,0,0,0.04)] dark:bg-gray-900 dark:text-white">
                      {r.firstName} {r.lastName}
                    </TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm text-gray-600 dark:text-gray-400">
                      {r.baseSalary.toFixed(2)} {currency()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm text-gray-600 dark:text-gray-400">
                      {r.hourlyRate.toFixed(2)} {currency()}/h
                    </TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm text-gray-600 dark:text-gray-400">{formatHours(r.hours)}</TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm text-red-500">{r.advancesDeducted.toFixed(2)} {currency()}</TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm text-red-500">{r.consommation.toFixed(2)} {currency()}</TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm text-red-500">{r.penalties.toFixed(2)} {currency()}</TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm text-green-600 dark:text-green-400">
                      {r.bonuses.toFixed(2)} {currency()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm font-medium text-gray-800 dark:text-white">
                      {r.brut.toFixed(2)} {currency()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm">
                      <div className="flex items-center justify-center gap-2">
                        <div className="flex flex-col items-center">
                          <span className="font-semibold text-green-600 dark:text-green-400">
                            {r.netToPay.toFixed(2)} {currency()}
                          </span>
                          {/* The calculated net stays visible next to the amount the manager set */}
                          {r.adjustment && (
                            <span
                              className="text-xs text-gray-400 line-through"
                              title={t("Calculated net")}
                            >
                              {r.net.toFixed(2)} {currency()}
                            </span>
                          )}
                        </div>
                        {r.adjustment && (
                          <span
                            className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-700 dark:bg-amber-500/15 dark:text-amber-400"
                            title={[r.adjustment.by, r.adjustment.reason].filter(Boolean).join(" · ")}
                          >
                            {t("Edited")}
                          </span>
                        )}
                        {!closed && (
                          <button
                            type="button"
                            onClick={() => setEditing(r)}
                            aria-label={t("Change the net to pay of {name}", { name: `${r.firstName} ${r.lastName}` })}
                            title={t("Change the net to pay")}
                            className="rounded-md px-1.5 py-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/[0.05] dark:hover:text-gray-200"
                          >
                            ✎
                          </button>
                        )}
                      </div>
                    </TableCell>
                    {/* Whether the salary was given, and when: can be marked after the month is closed */}
                    <TableCell className="whitespace-nowrap p-3 text-center text-sm">
                      {r.payment?.paidOn ? (
                        <button
                          type="button"
                          onClick={() => setPaying(r)}
                          title={[r.payment.by, r.payment.at && new Date(r.payment.at).toLocaleString()].filter(Boolean).join(" · ")}
                          className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700 hover:ring-2 hover:ring-green-300 dark:bg-green-500/15 dark:text-green-400"
                        >
                          {t("Given on {day}", { day: shortDay(r.payment.paidOn) })}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPaying(r)}
                          aria-label={t("Mark the salary of {name} as given", { name: `${r.firstName} ${r.lastName}` })}
                          className="rounded-full border border-gray-300 px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/[0.03]"
                        >
                          {t("Not given")}
                        </button>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap p-3 text-right">
                      <Link
                        href={`/reporting/employee/${r.empId}?tab=payroll&${rangeQuery(range)}&from=monthly-payroll`}
                        className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-600 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-500/10 dark:text-brand-400 dark:hover:bg-brand-500/20"
                      >
                        {t("Details")}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}

                {/* Totals row */}
                <TableRow key="totals" className="border-t-2 border-gray-300 bg-gray-100 dark:border-gray-700 dark:bg-gray-800">
                  <TableCell className="sticky left-0 z-10 whitespace-nowrap bg-gray-100 p-3 text-sm font-bold uppercase text-gray-800 shadow-[2px_0_4px_rgba(0,0,0,0.04)] dark:bg-gray-800 dark:text-white">
                    {t("Total")}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-gray-800 dark:text-white">
                    {colTotals.baseSalary.toFixed(2)} {currency()}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm text-gray-400">—</TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-gray-800 dark:text-white">
                    {formatHours(colTotals.hours)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-red-500">
                    {colTotals.advances.toFixed(2)} {currency()}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-red-500">
                    {colTotals.consommation.toFixed(2)} {currency()}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-red-500">
                    {colTotals.penalties.toFixed(2)} {currency()}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-green-600 dark:text-green-400">
                    {colTotals.bonuses.toFixed(2)} {currency()}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-gray-800 dark:text-white">
                    {colTotals.brut.toFixed(2)} {currency()}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-green-600 dark:text-green-400">
                    {colTotals.net.toFixed(2)} {currency()}
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 text-center text-sm font-bold text-gray-800 dark:text-white">
                    {paidCount} / {payrollRows.length}
                  </TableCell>
                  <TableCell className="p-3">{null}</TableCell>
                </TableRow>
              </>
            ) : (
              <TableRow key="empty">
                <TableCell className="p-6 text-center text-sm text-gray-400">{t("No employees found")}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
                <TableCell className="p-6">{null}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <p className="text-xs text-gray-400">{t("Scroll the table right to see all columns — employee names stay fixed in place.")}</p>

      {paying && (
        <SalaryPaidModal
          isOpen
          onClose={() => setPaying(null)}
          onSaved={reload}
          range={range}
          empId={paying.empId}
          employeeName={`${paying.firstName} ${paying.lastName}`}
          netToPay={paying.netToPay}
          payment={paying.payment}
        />
      )}

      {editing && (
        <NetToPayModal
          isOpen
          onClose={() => setEditing(null)}
          onSaved={reload}
          range={range}
          empId={editing.empId}
          employeeName={`${editing.firstName} ${editing.lastName}`}
          calculatedNet={editing.net}
          adjustment={editing.adjustment}
        />
      )}
    </div>
  );
};

const TotalPill: React.FC<{ label: string; value: string; negative?: boolean; highlight?: boolean }> = ({
  label,
  value,
  negative,
  highlight,
}) => (
  <div
    className={`rounded-xl border px-4 py-2 text-right ${
      highlight
        ? "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-500/10"
        : "border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-white/[0.03]"
    }`}
  >
    <div className="text-xs text-gray-500 dark:text-gray-400">{t(label)}</div>
    <div
      className={`text-sm font-bold ${
        highlight ? "text-green-600 dark:text-green-400" : negative ? "text-red-500" : "text-gray-800 dark:text-white"
      }`}
    >
      {value}
    </div>
  </div>
);

// useSearchParams needs a Suspense boundary for production builds
const MonthlyPayrollView: React.FC = () => (
  <Suspense fallback={null}>
    <MonthlyPayrollContent />
  </Suspense>
);

export default MonthlyPayrollView;