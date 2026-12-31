import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { DateRange } from "@/components/reporting/types";
import { getAdvanceWeekRange, deleteAdvance } from "@/lib/reporting";
import { fetchPayrollPeriod, PayrollRow } from "@/lib/payrollApi";
import { API_BASE_URL } from "@/lib/config";
import { ensureOk, friendlyError } from "@/lib/errors";
import { toast } from "@/lib/notify";

export interface WeeklyAdvanceRow {
  empId: number | string;
  firstName: string;
  lastName: string;
  hourlyRate: number;
  hours: number;
  absences: number;
  weeklySalary: number; // brut for the week: hours * hourlyRate
  consommation: number;
  advanceOffer: number;
  advanceGiven: boolean;
  givenAmount: number; // what was really given this week (may differ from the offer)
  advanceId?: string; // present only when advanceGiven is true; needed to revoke
}

export function useWeeklyAdvancesList(initialRange?: DateRange) {
  const [range, setRangeState] = useState<DateRange>(initialRange ?? getAdvanceWeekRange()); // Thursday → Wednesday, new week from Friday
  // The pay of each employee, calculated by the server (GET /payroll/period)
  const [lines, setLines] = useState<PayrollRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [empFilter, setEmpFilter] = useState(""); // employee id, "" = all employees

  // Each call gets an id; a response is only applied if no newer call started meanwhile
  const req = useRef(0);

  const load = useCallback(async (r: DateRange = range) => {
    const reqId = ++req.current;
    setLoading(true);
    setError("");
    try {
      const period = await fetchPayrollPeriod(r);
      if (reqId !== req.current) return; // outdated response → ignore
      setLines(period.rows);
      setRangeState(r);
    } catch (err) {
      if (reqId !== req.current) return;
      console.error("Error loading weekly advances:", err);
      setError(friendlyError(err, "Couldn't load the weekly advances"));
    } finally {
      if (reqId === req.current) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    load(initialRange ?? getAdvanceWeekRange());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Employees of this week for the dropdown, sorted by name
  const employeeOptions = useMemo(
    () =>
      lines
        .map((l) => ({ id: String(l.empId), name: `${l.firstName} ${l.lastName}`.trim() }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [lines]
  );
  // An employee picked in another week who isn't in this one → show everyone
  const activeFilter = employeeOptions.some((e) => e.id === empFilter) ? empFilter : "";

  const advanceRows: WeeklyAdvanceRow[] = useMemo(
    () =>
      lines
        .filter((l) => !activeFilter || String(l.empId) === activeFilter)
        .map((l) => ({
          empId: l.empId,
          firstName: l.firstName,
          lastName: l.lastName,
          hourlyRate: l.hourlyRate,
          hours: l.hours,
          absences: l.absences,
          weeklySalary: l.gross,
          consommation: l.consommation,
          advanceOffer: l.advanceOffer,
          advanceGiven: l.advancesCount > 0,
          givenAmount: l.advances,
          advanceId: l.advanceId ?? undefined,
        })),
    [lines, activeFilter]
  );

  // The line of one employee, changed in place (after giving or taking back an advance)
  const patchLine = (empId: number | string, change: (l: PayrollRow) => PayrollRow) =>
    setLines((prev) => prev.map((l) => (String(l.empId) === String(empId) ? change(l) : l)));

  const giveAdvance = useCallback(
    async (empId: number | string, amount: number, date: string) => {
      const res = await fetch(`${API_BASE_URL}/advances`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          emp_id: empId,
          amount,
          date,
          reason: `Weekly advance (${range.start} to ${range.end})`,
        }),
      });
      await ensureOk(res); // the modal catches this and shows the message
      const created = await res.json();
      patchLine(empId, (l) => ({
        ...l,
        advances: l.advances + amount,
        advancesCount: l.advancesCount + 1,
        advanceId: created._id,
      }));
      toast.success("Advance given.");
    },
    [range]
  );

  const revokeAdvance = useCallback(async (advanceId: string | undefined) => {
    if (!advanceId) return;
    const previous = lines;
    // Several advances in the week: only the server knows what is left after removing one
    const several = lines.some((l) => l.advanceId === advanceId && l.advancesCount > 1);
    setLines((prev) =>
      prev.map((l) =>
        l.advanceId === advanceId && !several ? { ...l, advances: 0, advancesCount: 0, advanceId: null } : l
      )
    );
    try {
      await deleteAdvance(advanceId);
      if (several) await load();
    } catch (err) {
      setLines(previous);
      toast.error(friendlyError(err, "Couldn't remove the advance"));
    }
  }, [lines, load]);

  return {
    range,
    setRange: load,
    advanceRows,
    employeeOptions,
    empFilter: activeFilter,
    setEmpFilter,
    loading,
    error,
    giveAdvance,
    revokeAdvance,
  };
}
