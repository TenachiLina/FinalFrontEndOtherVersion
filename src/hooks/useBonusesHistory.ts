// → save as: hooks/useBonusesHistory.ts
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Employee, DateRange } from "@/components/reporting/types";
import { getThisMonthRange, fetchEmployees } from "@/lib/reporting";
import { BonusRecord, fetchBonuses, deleteBonus } from "@/lib/bonuses";
import { friendlyError } from "@/lib/errors";
import { toast } from "@/lib/notify";

export interface BonusHistoryRow extends BonusRecord {
  employeeName: string;
}

export function useBonusesHistory() {
  const [range, setRangeState] = useState<DateRange>(getThisMonthRange());
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [bonuses, setBonuses] = useState<BonusRecord[]>([]);
  const [empFilter, setEmpFilter] = useState(""); // employee id, "" = all employees
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Each call gets an id; a response is only applied if no newer call started meanwhile
  const req = useRef(0);

  const load = useCallback(async (r: DateRange) => {
    const reqId = ++req.current;
    setLoading(true);
    setError("");
    try {
      const [emps, list] = await Promise.all([fetchEmployees(), fetchBonuses(r)]);
      if (reqId !== req.current) return; // outdated response → ignore
      setEmployees(emps);
      setBonuses(list);
      setRangeState(r);
    } catch (err) {
      if (reqId !== req.current) return;
      console.error("Error loading bonus history:", err);
      setError(friendlyError(err, "Couldn't load the bonus history"));
    } finally {
      if (reqId === req.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(getThisMonthRange());
  }, [load]);

  const rows: BonusHistoryRow[] = useMemo(() => {
    return bonuses
      .map((b) => {
        const emp = employees.find((e) => String(e.emp_id) === String(b.empId));
        return { ...b, employeeName: emp ? `${emp.FirstName} ${emp.LastName}`.trim() : `#${b.empId}` };
      })
      .filter((b) => !empFilter || String(b.empId) === empFilter)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }, [bonuses, employees, empFilter]);

  // Employees for the dropdown, sorted by name
  const employeeOptions = useMemo(
    () =>
      employees
        .map((e) => ({ id: String(e.emp_id), name: `${e.FirstName} ${e.LastName}`.trim() }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees]
  );

  const total = useMemo(() => Number(rows.reduce((s, b) => s + b.amount, 0).toFixed(2)), [rows]);

  const revokeBonus = useCallback(
    async (id: string) => {
      const previous = bonuses;
      setBonuses((prev) => prev.filter((b) => b.id !== id));
      try {
        await deleteBonus(id);
        toast.success("Bonus removed.");
      } catch (err) {
        setBonuses(previous);
        toast.error(friendlyError(err, "Couldn't remove the bonus"));
      }
    },
    [bonuses]
  );

  return { range, setRange: load, rows, total, employeeOptions, empFilter, setEmpFilter, loading, error, revokeBonus };
}