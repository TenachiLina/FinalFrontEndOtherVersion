"use client";
import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Table, TableHeader, TableBody, TableRow, TableCell } from "../ui/table";
import SimpleRangePicker from "./SimpleRangePicker";
import { useAdvancesReport } from "@/hooks/useAdvancesReport";
import { AdvanceRecord, DateRange } from "@/components/reporting/types";
import { getThisMonthRange } from "@/lib/reporting";

import { currency } from "@/lib/payrollConfig";
import LoadError from "@/components/ui/feedback/LoadError";
import { t } from "@/lib/i18n";
import { confirmDialog } from "@/lib/notify";
const TABLE_HEADERS = ["Employee", "Amount", "Date", "Reason", ""];

const AdvancesView: React.FC = () => {
  const { advances, employees, loading, error, revokeAdvance } = useAdvancesReport();
  const [range, setRange] = useState<DateRange>(getThisMonthRange());
  const [empFilter, setEmpFilter] = useState(""); // "" = all employees

  // Employees for the dropdown, sorted by name
  const employeeOptions = useMemo(
    () =>
      employees
        .map((e) => ({ id: String(e.emp_id), name: `${e.FirstName} ${e.LastName}`.trim() }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees]
  );

  // Keep only advances inside the selected range (compares the YYYY-MM-DD part, so
  // it also works if the API returns full ISO timestamps).
  const filteredAdvances = useMemo(
    () =>
      advances.filter((a: AdvanceRecord) => {
        const day = String(a.date).slice(0, 10);
        return day >= range.start && day <= range.end && (!empFilter || String(a.empId) === empFilter);
      }),
    [advances, range, empFilter]
  );

  // Recomputed from the filtered list so it always matches what's in the table
  const totalAdvanced = useMemo(
    () => filteredAdvances.reduce((sum, a) => sum + (Number(a.amount) || 0), 0),
    [filteredAdvances]
  );

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-800 dark:text-white">{t("Advance History")}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">{t("Salary advances given to employees.")}</p>
      </div>

      <SimpleRangePicker range={range} onApply={setRange} />

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-1">
          <label htmlFor="advances-employee" className="text-xs font-medium text-gray-500 dark:text-gray-400">{t("Employee")}</label>
          <select
            id="advances-employee"
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            className="w-56 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <option value="">{t("All employees")}</option>
            {employeeOptions.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </div>

        <div className="ml-auto rounded-2xl border border-gray-200 bg-gray-50 px-5 py-2.5 text-end dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="text-xs text-gray-500 dark:text-gray-400">{t("Total Advanced")}</div>
          <div className="text-lg font-bold text-gray-800 dark:text-white">{totalAdvanced.toFixed(2)} {currency()}</div>
        </div>
      </div>

      {error && (
        <LoadError title="Couldn't load the advances" message={error} onRetry={() => window.location.reload()} />
      )}
      {loading && <div className="text-sm text-gray-500 dark:text-gray-400">{t("Loading…")}</div>}

      <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800">
        <Table className="min-w-full">
          <TableHeader className="bg-gray-50 dark:bg-gray-800/60">
            <TableRow>
              {TABLE_HEADERS.map((h, idx) => (
                <TableCell key={`${h}-${idx}`} isHeader className="p-3 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">
                  {t(h)}
                </TableCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredAdvances.length ? (
              filteredAdvances.map((a: AdvanceRecord, idx: number) => (
                <TableRow key={a.id || idx}>
                  <TableCell className="p-3 text-sm font-medium text-gray-800 dark:text-white">
                    {a.employee ? (
                      <Link href={`/reporting/employee/${a.empId}`} className="hover:text-brand-500">
                        {a.employee.FirstName} {a.employee.LastName}
                      </Link>
                    ) : (
                      `#${a.empId}`
                    )}
                  </TableCell>
                  <TableCell className="p-3 text-sm text-gray-600 dark:text-gray-400">{a.amount.toFixed(2)} {currency()}</TableCell>
                  <TableCell className="p-3 text-sm text-gray-600 dark:text-gray-400">{a.date}</TableCell>
                  <TableCell className="p-3 text-sm text-gray-500 dark:text-gray-400">{a.reason || "—"}</TableCell>
                  <TableCell className="p-3 text-right">
                    <button
                      onClick={async () => {
                        // Revoking removes a deduction from the payroll: ask first
                        if (!(await confirmDialog({ title: t("Revoke this advance?"), confirmLabel: t("Revoke"), danger: true }))) return;
                        revokeAdvance(a.id);
                      }}
                      className="text-sm font-medium text-red-500 hover:text-red-600"
                    >
                      {t("Revoke")}
                    </button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow key="empty">
                <TableCell className="p-6 text-center text-sm text-gray-400">{t("No advances in this range")}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

export default AdvancesView;