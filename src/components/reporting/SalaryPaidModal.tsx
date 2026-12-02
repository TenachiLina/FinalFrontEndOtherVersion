"use client";
import React, { useEffect, useState } from "react";
import { Modal } from "../ui/modal";
import { DateRange } from "./types";
import DateInput from "@/components/form/DateInput";
import { currency } from "@/lib/payrollConfig";
import { friendlyError } from "@/lib/errors";
import { locale, t } from "@/lib/i18n";
import { fetchSalaryPayments, saveSalaryPayment, SalaryPayment } from "@/lib/payrollApi";

interface SalaryPaidModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after a save, so the page reloads the payroll */
  onSaved: () => void;
  range: DateRange;
  empId: number | string;
  employeeName: string;
  /** The net to pay of the period */
  netToPay: number;
  /** The mark in force, or null when the salary wasn't given */
  payment: SalaryPayment | null;
}

/** Today in the browser's time zone, "YYYY-MM-DD". */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const money = (n: number) => `${n.toFixed(2)} ${currency()}`;

/** "YYYY-MM-DD" as the reader's short date. */
export const shortDay = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(locale(), { day: "2-digit", month: "2-digit", year: "numeric" });

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" }) : "";

/**
 * Marks an employee's salary as given, on a day (today by default). Every
 * mark stays listed with who made it and when; the server keeps them all.
 */
const SalaryPaidModal: React.FC<SalaryPaidModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  range,
  empId,
  employeeName,
  netToPay,
  payment,
}) => {
  const [paidOn, setPaidOn] = useState("");
  const [history, setHistory] = useState<SalaryPayment[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setPaidOn(payment?.paidOn ?? today());
    setError("");
    setSaving(false);
    setLoadingHistory(true);
    let stale = false;
    fetchSalaryPayments(range, empId)
      .then((list) => !stale && setHistory(list))
      .catch(() => !stale && setHistory([]))
      .finally(() => !stale && setLoadingHistory(false));
    return () => {
      stale = true;
    };
  }, [isOpen, range, empId, payment]);

  const save = async (day: string | null) => {
    if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return setError(t("Pick a date."));
    setSaving(true);
    setError("");
    try {
      await saveSalaryPayment(range, empId, day);
      onSaved();
      onClose();
    } catch (err) {
      setError(friendlyError(err, "Couldn't save the payment"));
      setSaving(false);
    }
  };

  const labelCls = "mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300";

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="m-4 max-w-[480px] p-6">
      <h3 className="mb-1 text-lg font-semibold text-gray-800 dark:text-white">{t("Salary given")}</h3>
      <p className="mb-5 text-sm text-gray-500 dark:text-gray-400">{employeeName}</p>

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-white/[0.03]">
          <span className="text-gray-600 dark:text-gray-400">{t("Net to pay")}</span>
          <span className="font-semibold text-gray-800 dark:text-white">{money(netToPay)}</span>
        </div>

        <div>
          <label className={labelCls}>{t("Date given")}</label>
          <DateInput value={paidOn} onChange={setPaidOn} className="w-full" />
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</div>
        )}

        <div>
          <div className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">{t("History")}</div>
          {loadingHistory ? (
            <div className="text-sm text-gray-500 dark:text-gray-400">{t("Loading…")}</div>
          ) : history.length ? (
            <ul className="max-h-40 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800">
              {history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                  <span className="text-gray-800 dark:text-white">
                    {h.paidOn
                      ? t("Given on {day} ({amount})", { day: shortDay(h.paidOn), amount: money(h.amount) })
                      : t("Marked as not given")}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">{[h.by, when(h.at)].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-sm text-gray-500 dark:text-gray-400">{t("Not given yet.")}</div>
          )}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-3">
        {payment && (
          <button
            onClick={() => save(null)}
            disabled={saving}
            className="mr-auto rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/[0.03]"
          >
            {t("Not given")}
          </button>
        )}
        <button
          onClick={onClose}
          disabled={saving}
          className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/[0.03]"
        >
          {t("Cancel")}
        </button>
        <button
          onClick={() => save(paidOn)}
          disabled={saving}
          className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
        >
          {saving ? t("Saving…") : t("Mark as given")}
        </button>
      </div>
    </Modal>
  );
};

export default SalaryPaidModal;
