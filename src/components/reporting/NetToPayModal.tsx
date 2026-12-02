"use client";
import React, { useEffect, useState } from "react";
import { Modal } from "../ui/modal";
import { DateRange } from "./types";
import { currency } from "@/lib/payrollConfig";
import { friendlyError } from "@/lib/errors";
import { locale, t } from "@/lib/i18n";
import { fetchNetAdjustments, saveNetAdjustment, NetAdjustment } from "@/lib/payrollApi";

interface NetToPayModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after a save, so the page reloads the payroll */
  onSaved: () => void;
  range: DateRange;
  empId: number | string;
  employeeName: string;
  /** The net calculated from hours, deductions and bonuses */
  calculatedNet: number;
  /** The manager's amount in force, or null */
  adjustment: NetAdjustment | null;
}

const money = (n: number) => `${n.toFixed(2)} ${currency()}`;

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" }) : "";

/**
 * The exact net to pay an employee (e.g. 34 567.89 paid as 34 500). The
 * calculated net stays shown, and every change is listed with who made it,
 * when, from what and why: the server keeps them all.
 */
const NetToPayModal: React.FC<NetToPayModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  range,
  empId,
  employeeName,
  calculatedNet,
  adjustment,
}) => {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [history, setHistory] = useState<NetAdjustment[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setAmount(String(adjustment?.amount ?? calculatedNet));
    setReason("");
    setError("");
    setSaving(false);
    setLoadingHistory(true);
    let stale = false;
    fetchNetAdjustments(range, empId)
      .then((list) => !stale && setHistory(list))
      .catch(() => !stale && setHistory([]))
      .finally(() => !stale && setLoadingHistory(false));
    return () => {
      stale = true;
    };
  }, [isOpen, range, empId, adjustment, calculatedNet]);

  const save = async (value: number | null) => {
    setSaving(true);
    setError("");
    try {
      await saveNetAdjustment(range, empId, value, reason.trim());
      onSaved();
      onClose();
    } catch (err) {
      setError(friendlyError(err, "Couldn't save the net to pay"));
      setSaving(false);
    }
  };

  const handleSubmit = () => {
    const n = Number(amount.replace(",", "."));
    if (amount.trim() === "" || !Number.isFinite(n)) return setError(t("Enter an amount."));
    if (!reason.trim()) return setError(t("Add a reason for this change."));
    return save(Number(n.toFixed(2)));
  };

  const inputCls =
    "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:border-brand-500 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300";
  const labelCls = "mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300";

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="m-4 max-w-[520px] p-6">
      <h3 className="mb-1 text-lg font-semibold text-gray-800 dark:text-white">{t("Net to pay")}</h3>
      <p className="mb-5 text-sm text-gray-500 dark:text-gray-400">{employeeName}</p>

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-white/[0.03]">
          <span className="text-gray-600 dark:text-gray-400">{t("Calculated net")}</span>
          <span className="font-semibold text-gray-800 dark:text-white">{money(calculatedNet)}</span>
        </div>

        <div>
          <label htmlFor="net-to-pay-amount" className={labelCls}>
            {t("Amount to pay")} ({currency()})
          </label>
          <input
            id="net-to-pay-amount"
            type="number"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={inputCls}
            autoFocus
          />
        </div>
        <div>
          <label htmlFor="net-to-pay-reason" className={labelCls}>
            {t("Reason")}
          </label>
          <textarea
            id="net-to-pay-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("e.g. Rounded to a whole amount")}
            className={inputCls}
          />
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</div>
        )}

        <div>
          <div className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">{t("Changes")}</div>
          {loadingHistory ? (
            <div className="text-sm text-gray-500 dark:text-gray-400">{t("Loading…")}</div>
          ) : history.length ? (
            <ul className="max-h-48 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800">
              {history.map((h) => (
                <li key={h.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-gray-800 dark:text-white">
                      {h.amount === null
                        ? t("Back to the calculated net ({amount})", { amount: money(h.calculatedNet) })
                        : t("{from} → {to}", { from: money(h.calculatedNet), to: money(h.amount) })}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {[h.by, when(h.at)].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                  {h.reason && <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{h.reason}</div>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-sm text-gray-500 dark:text-gray-400">{t("No changes yet: the calculated net is paid.")}</div>
          )}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-3">
        {adjustment && (
          <button
            onClick={() => save(null)}
            disabled={saving}
            className="mr-auto rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/[0.03]"
          >
            {t("Pay the calculated net")}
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
          onClick={handleSubmit}
          disabled={saving}
          className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
        >
          {saving ? t("Saving…") : t("Save")}
        </button>
      </div>
    </Modal>
  );
};

export default NetToPayModal;
