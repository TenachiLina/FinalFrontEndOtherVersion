"use client";
import React, { useState } from "react";
import { Table, TableHeader, TableBody, TableRow, TableCell } from "../ui/table";
import BonusModal from "./BonusModal";
import { useBonusesList, BonusEmployeeRow } from "@/hooks/useBonusesList";

import { currency } from "@/lib/payrollConfig";
import LoadError from "@/components/ui/feedback/LoadError";
import { t } from "@/lib/i18n";
const EMPLOYEE_HEADERS = ["Employee", "Bonuses This Month", "Total This Month", "Action"];

const BonusesGiveView: React.FC = () => {
  const { range, employeeRows, totalGiven, employeeOptions, empFilter, setEmpFilter, loading, error, giveBonus } =
    useBonusesList();

  // Employee for which the "Give Bonus" modal is open (null = closed)
  const [selected, setSelected] = useState<BonusEmployeeRow | null>(null);

  // The totals row only adds up the employees listed (picking one employee hides the others)
  const totalCount = employeeRows.reduce((s, r) => s + r.count, 0);
  const totalListed = employeeRows.reduce((s, r) => s + r.total, 0);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-800 dark:text-white">{t("Give Bonuses")}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {t("Give bonuses to employees. Bonuses are added to the net salary.")}
        </p>
      </div>

      <p className="text-sm text-gray-500 dark:text-gray-400">
        {t("This month:")}{" "}
        <span className="font-medium text-gray-800 dark:text-white">
          {range.start} → {range.end}
        </span>
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label={t("Employee")}
          value={empFilter}
          onChange={(e) => setEmpFilter(e.target.value)}
          className="w-56 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
        >
          <option value="">{t("All employees")}</option>
          {employeeOptions.map((e) => (
            <option key={e.id} value={e.id}>{e.name}</option>
          ))}
        </select>
        <div className="ms-auto rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-end dark:border-green-900 dark:bg-green-500/10">
          <div className="text-xs text-gray-500 dark:text-gray-400">{t("Total Bonuses (this month)")}</div>
          <div className="text-sm font-bold text-green-600 dark:text-green-400">{totalGiven.toFixed(2)} {currency()}</div>
        </div>
      </div>

      {error && (
        <LoadError title="Couldn't load the bonuses" message={error} onRetry={() => window.location.reload()} />
      )}
      {loading && <div className="text-sm text-gray-500 dark:text-gray-400">{t("Loading…")}</div>}

      <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800">
        <Table className="min-w-full">
          <TableHeader className="bg-gray-50 dark:bg-gray-800/60">
            <TableRow>
              {EMPLOYEE_HEADERS.map((h) => (
                <TableCell key={h} isHeader className="p-3 text-start text-sm font-semibold text-gray-700 dark:text-gray-300">
                  {t(h)}
                </TableCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {employeeRows.length ? (
              <>
                {employeeRows.map((r: BonusEmployeeRow) => (
                  <TableRow key={r.empId}>
                    <TableCell className="p-3 text-sm font-medium text-gray-800 dark:text-white">
                      {r.firstName} {r.lastName}
                    </TableCell>
                    <TableCell className={`p-3 text-sm ${r.count ? "font-medium text-gray-800 dark:text-white" : "text-gray-400"}`}>
                      {r.count || "—"}
                    </TableCell>
                    <TableCell className={`p-3 text-sm ${r.total ? "font-semibold text-green-600 dark:text-green-400" : "text-gray-400"}`}>
                      {r.total ? `${r.total.toFixed(2)} ${currency()}` : "—"}
                    </TableCell>
                    <TableCell className="p-3">
                      <button onClick={() => setSelected(r)} className="text-sm font-medium text-brand-500 hover:text-brand-600">
                        {t("Give Bonus")}
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow key="totals" className="border-t-2 border-gray-300 bg-gray-100 dark:border-gray-700 dark:bg-gray-800">
                  <TableCell className="p-3 text-sm font-bold uppercase text-gray-800 dark:text-white">{t("Total")}</TableCell>
                  <TableCell className="p-3 text-sm font-bold text-gray-800 dark:text-white">{totalCount}</TableCell>
                  <TableCell className="p-3 text-sm font-bold text-green-600 dark:text-green-400">{totalListed.toFixed(2)} {currency()}</TableCell>
                  <TableCell className="p-3">{null}</TableCell>
                </TableRow>
              </>
            ) : (
              <TableRow key="empty">
                <TableCell className="p-6 text-center text-sm text-gray-400">{t("No employees found")}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <BonusModal
        isOpen={selected !== null}
        onClose={() => setSelected(null)}
        employeeName={selected ? `${selected.firstName} ${selected.lastName}` : ""}
        onConfirm={(amount, date, reason) => giveBonus(selected!.empId, amount, date, reason)}
      />
    </div>
  );
};

export default BonusesGiveView;