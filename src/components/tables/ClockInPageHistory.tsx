"use client";
import React, { useEffect, useMemo, useState, useRef} from "react";
import { API_BASE_URL } from "@/lib/config";
import { ensureOk, friendlyError } from "@/lib/errors";
import { confirmDialog, toast } from "@/lib/notify";
import LoadError from "@/components/ui/feedback/LoadError";
import {
  upsertWorktime,
  getWorktimesByDate,
} from "./worktime.api";
import { t } from "@/lib/i18n";
import DateInput from "@/components/form/DateInput";
import TimeSelect from "@/components/form/TimeSelect";
import {
  groupPunchesIntoSessions,
  plannedShiftsByEmployee,
  sessionMinutes,
  type PlanningLike,
  type PunchSession,
} from "@/lib/punchSessions";

interface AttendanceLog {
  _id?: string;
  deviceUserId: string;
  timestamp: string;
  deviceLogId?: string;
  processed?: boolean;
  /** "in" or "out" when a manager said so; null for the machine's punches */
  punchType?: "in" | "out" | null;

  // Employee information returned by backend
  employeeNumber?: string | number;
  firstName?: string;
  lastName?: string;
}

interface GroupedAttendance {
  id: string;
  employeeNumber: string | number;
  firstName?: string;
  lastName?: string;
  /** Work day (YYYY-MM-DD): a night shift's clock-out after midnight counts for the day before. */
  date: string;
  /** null: the clock-in is missing. */
  clockIn: string | null;
  clockOut: string | null;
  /** The row's punches (clock-in and/or clock-out). */
  logs: AttendanceLog[];
  inLog: AttendanceLog | null;
  outLog: AttendanceLog | null;
  /** The punch this row lacks, once it can't come anymore. */
  missing: "clockIn" | "clockOut" | null;
  /** A punch left out of the clock-ins and clock-outs (double scan, clock-in made twice). */
  extra?: boolean;
}

const PAGE_SIZE = 15;

/** The columns the list can be sorted by. */
type SortKey = "number" | "lastName" | "firstName" | "date" | "clockIn" | "clockOut" | "status";
type SortState = { key: SortKey; dir: "asc" | "desc" } | null;

/** The time of day of a punch, "HH:MM" in Algerian time ("" when there is none). */
const timeOfDay = (timestamp: string | null) => (timestamp ? formatTime(timestamp) : "");

/** Status order: complete first, then missing clock-in, missing clock-out, incomplete, extra. */
function statusRank(row: GroupedAttendance) {
  if (row.extra) return 4;
  if (row.missing === "clockIn") return 1;
  if (row.missing === "clockOut") return 2;
  if (!row.clockIn || !row.clockOut) return 3;
  return 0;
}

const instant = (row: GroupedAttendance) => new Date((row.clockIn ?? row.clockOut)!).getTime();

/** Compares two rows on one column, ascending. */
function compareBy(key: SortKey, a: GroupedAttendance, b: GroupedAttendance): number {
  const text = (x: unknown) => String(x ?? "").toLocaleLowerCase();
  switch (key) {
    case "number":
      return Number(a.employeeNumber) - Number(b.employeeNumber);
    case "lastName":
      return text(a.lastName).localeCompare(text(b.lastName));
    case "firstName":
      return text(a.firstName).localeCompare(text(b.firstName));
    case "date":
      return a.date.localeCompare(b.date) || instant(a) - instant(b);
    case "clockIn":
      return timeOfDay(a.clockIn).localeCompare(timeOfDay(b.clockIn));
    case "clockOut":
      return timeOfDay(a.clockOut).localeCompare(timeOfDay(b.clockOut));
    case "status":
      return statusRank(a) - statusRank(b);
  }
}

/** A column header that sorts the list: a click sorts, a second click reverses. */
function SortHeader({
  column,
  label,
  sort,
  onSort,
}: {
  column: SortKey;
  label: string;
  sort: SortState;
  onSort: (key: SortKey) => void;
}) {
  const active = sort?.key === column;
  return (
    <th
      className="border-b border-gray-200 px-4 py-2 text-left text-xs font-semibold"
      aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button type="button" onClick={() => onSort(column)} className="inline-flex items-center gap-1 hover:text-gray-900">
        {/* The label on its own: the help guides point at it by its text */}
        <span>{label}</span>
        <span aria-hidden className={active ? "text-gray-700" : "text-gray-300"}>
          {active ? (sort!.dir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

function formatDateTime(timestamp: string) {
  const d = new Date(timestamp);

  if (Number.isNaN(d.getTime())) {
    return timestamp;
  }

  // Afficher le timestamp en heure algérienne (UTC+1).
  const algeriaDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

  const algeriaTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);

  const [year, month, day] = algeriaDate.split("-");

  return `${day}/${month}/${year} ${algeriaTime}`;
}


function getMinutesBetween(
  clockIn: string,
  clockOut: string
) {
  const inDate = new Date(clockIn);
  const outDate = new Date(clockOut);

  if (
    Number.isNaN(inDate.getTime()) ||
    Number.isNaN(outDate.getTime())
  ) {
    return null;
  }

  let difference =
    (outDate.getTime() - inDate.getTime()) / 60000;

  // Overnight
  if (difference < 0) {
    difference += 24 * 60;
  }

  return difference;
}

function formatDate(timestamp: string) {
  const formatted = formatDateTime(timestamp);
  return formatted.split(" ")[0] ?? formatted;
}

function formatTime(timestamp: string | null) {
  if (!timestamp) {
    return "—";
  }

  const formatted = formatDateTime(timestamp);
  return formatted.split(" ")[1] ?? formatted;
}

function normalizeDeviceId(value: string) {
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim();
}

function formatDateForInput(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(date.getDate()).padStart(2, "0")}`;
}

// Punches are shown in Algerian time. Algeria is UTC+1 all year (no
// daylight saving), so a time typed on this page is read in the same zone.
const ALGIERS_OFFSET = "+01:00";

/** The Algerian date (YYYY-MM-DD) of a punch: the day the table shows it on. */
function algiersDate(timestamp: string) {
  const d = new Date(timestamp);

  if (Number.isNaN(d.getTime())) {
    return timestamp.substring(0, 10);
  }

  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** The ISO timestamp of `hhmm` (Algerian time) on the Algerian day `date`. */
function algiersTimestamp(date: string, hhmm: string) {
  return new Date(`${date}T${hhmm}:00${ALGIERS_OFFSET}`).toISOString();
}

/** `date` (YYYY-MM-DD) moved by `days`. */
function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().substring(0, 10);
}

/**
 * The planning of a range of days (both included). Without it punches are
 * still grouped, by the time between them, so a failure isn't fatal.
 */
async function loadPlanningRange(from: string, to: string): Promise<PlanningLike[]> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/planning?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      { cache: "no-store" }
    );
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
  } catch (err) {
    console.warn("Planning fetch failed:", err);
    return [];
  }
}

/**
 * One employee's punches grouped into work sessions on their planned shifts
 * (see groupPunchesIntoSessions): a missing punch spoils one session instead
 * of turning every later clock-in into a clock-out.
 */
function employeeSessions(
  punches: AttendanceLog[],
  planning: PlanningLike[],
  employeeNumber: string
) {
  return groupPunchesIntoSessions(
    punches,
    plannedShiftsByEmployee(planning).get(employeeNumber) ?? []
  );
}

/**
 * The session the punch at `timestamp` belongs to, read again from the
 * server (punches and planning around it).
 */
async function loadSessionOf(
  employeeNumber: string,
  timestamp: string
): Promise<PunchSession<AttendanceLog> | null> {
  const date = algiersDate(timestamp);

  const [response, planning] = await Promise.all([
    fetch(
      `${API_BASE_URL}/attendance/device-logs` +
        `?from=${encodeURIComponent(addDays(date, -1))}` +
        `&to=${encodeURIComponent(addDays(date, 1))}`,
      { cache: "no-store" }
    ),
    loadPlanningRange(addDays(date, -2), addDays(date, 1)),
  ]);

  await ensureOk(response);

  const data = await response.json();

  const logs: AttendanceLog[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.data)
    ? data.data
    : [];

  const at = new Date(timestamp).getTime();

  return (
    employeeSessions(
      logs.filter(
        (log) => normalizeDeviceId(log.deviceUserId) === employeeNumber
      ),
      planning,
      employeeNumber
    ).find((s) =>
      s.punches.some((p) => new Date(p.timestamp).getTime() === at)
    ) ?? null
  );
}

/** "DD/MM/YYYY" of a work day; the raw text of an unreadable punch. */
function formatWorkDay(row: GroupedAttendance) {
  const punch = row.inLog ?? row.outLog;
  if (punch && Number.isNaN(new Date(punch.timestamp).getTime())) {
    return punch.timestamp;
  }
  const [year, month, day] = row.date.split("-");
  return year && month && day ? `${day}/${month}/${year}` : row.date;
}

/**
 * A shift's start or end ("HH:MM"). GET /shifts sends startTime/endTime;
 * start_time/end_time are still read for older data.
 */
function shiftTime(
  shift: { startTime?: string; endTime?: string; start_time?: string; end_time?: string },
  which: "start" | "end"
) {
  const value =
    which === "start"
      ? shift?.startTime ?? shift?.start_time
      : shift?.endTime ?? shift?.end_time;

  return String(value ?? "00:00").slice(0, 5);
}

export default function ClockInPageHistory() {
  const today = new Date();

  const [fromDate, setFromDate] = useState(
    formatDateForInput(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - 50)
    )
  );

 
const [savingPunch, setSavingPunch] = useState(false);
const [savingAddPunch, setSavingAddPunch] = useState(false);
// A ref blocks a second click immediately, before React re-renders.
const addPunchInFlight = useRef(false);
  const [toDate, setToDate] = useState(formatDateForInput(today));

  const [search, setSearch] = useState("");

  const [logs, setLogs] = useState<AttendanceLog[]>([]);

  // Planning of the period: tells clock-ins from clock-outs
  const [planning, setPlanning] = useState<PlanningLike[]>([]);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(1);

  const [selectedLogs, setSelectedLogs] = useState<Set<string>>(
    new Set()
  );

  const [showAddModal, setShowAddModal] = useState(false);

const [newPunch, setNewPunch] = useState<{
  deviceUserId: string;
  timestamp: string;
  /** What the manager says this punch is: never guessed from the planning */
  punchType: "in" | "out";
  consomation: number;
  penalty: number;
  bonus: number;
}>({
  deviceUserId: "",
  timestamp: "",
  punchType: "in",
  consomation: 0,
  penalty: 0,
  bonus: 0,
});

const [employees, setEmployees] = useState<any[]>([]);
const [loadingEmployees, setLoadingEmployees] = useState(false);

  const [deviceStatus, setDeviceStatus] = useState<{
    connected: boolean;
    name: string;
    ip?: string;
  } | null>(null);

  const [editingPunch, setEditingPunch] = useState<{
  logId: string | null;
  value: string;
  mode: "edit" | "add-clock-out" | "add-clock-in";
  /** The column the manager edits: the punch keeps that role */
  punchType?: "in" | "out";
  /** The row being edited */
  rowId?: string;
  /** The row's other time, shown beside it and saved with it when changed */
  other?: { logId: string | null; value: string; original: string; punchType: "in" | "out" };
  clockInLogId?: string;
  /** For a missing clock-in: the clock-out it goes with. */
  clockOutLogId?: string;
  deviceUserId?: string;
  workDate?: string;
} | null>(null);

const [selectedEmployee, setSelectedEmployee] = useState("");
const [employeeQuery, setEmployeeQuery] = useState("");
const [showSuggestions, setShowSuggestions] = useState(false);
const searchBoxRef = useRef<HTMLDivElement>(null);
  // ---------------------------------------------------------
  // LOAD ATTENDANCE LOGS
  // ---------------------------------------------------------

  /**
   * Loads the period's punches. `quiet`: after a change, the table stays on
   * screen and on its page while the new punches arrive.
   */
  const loadLogs = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    try {
      if (!quiet) setLoading(true);
      setError(null);

      // A day more at the end: a night shift's clock-out after midnight is
      // on the day after the last one shown (see groupedLogs)
      const url =
        `${API_BASE_URL}/attendance/device-logs` +
        `?from=${encodeURIComponent(fromDate)}` +
        `&to=${encodeURIComponent(addDays(toDate, 1))}`;

      const [response, receivedPlanning] = await Promise.all([
        fetch(url, {
          cache: "no-store",
        }),
        // A day on each side: night shifts cross midnight
        loadPlanningRange(addDays(fromDate, -1), addDays(toDate, 1)),
      ]);

      await ensureOk(response);

      const data = await response.json();

      const receivedLogs = Array.isArray(data)
        ? data
        : Array.isArray(data?.data)
        ? data.data
        : [];

      setPlanning(receivedPlanning);
      setLogs(receivedLogs);
      if (!quiet) setPage(1);
      setSelectedLogs(new Set());
    } catch (err) {
      console.error(err);

      setError(friendlyError(err, "Couldn't load the clock-in records"));

      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  /**
   * After one punch is saved: only that employee's punches around it are read
   * again and swapped in, so the table doesn't reload, keeps its page and
   * shows the change at once. Falls back to a quiet full reload.
   */
  const refreshAround = async (employeeNumber: string, timestamp: string) => {
    try {
      const date = algiersDate(timestamp);
      const from = addDays(date, -1) < fromDate ? fromDate : addDays(date, -1);
      // The day after the last one shown is loaded too (night clock-outs)
      const to = addDays(date, 1) > addDays(toDate, 1) ? addDays(toDate, 1) : addDays(date, 1);
      if (from > to) return;
      const response = await fetch(
        `${API_BASE_URL}/attendance/device-logs?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { cache: "no-store" }
      );
      await ensureOk(response);
      const data = await response.json();
      const received: AttendanceLog[] = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
      const mine = (log: AttendanceLog) => normalizeDeviceId(log.deviceUserId) === employeeNumber;
      const inRange = (log: AttendanceLog) => {
        const day = algiersDate(log.timestamp);
        return day >= from && day <= to;
      };
      setLogs((previous) => [...previous.filter((log) => !(mine(log) && inRange(log))), ...received.filter(mine)]);
    } catch (err) {
      console.error("Couldn't refresh the employee's punches:", err);
      await loadLogs({ quiet: true });
    }
  };

  // Load initially
  useEffect(() => {
  loadLogs();
}, [fromDate, toDate]);

  // ---------------------------------------------------------
  // GROUP LOGS BY EMPLOYEE + DATE
  // ---------------------------------------------------------

  // ---------------------------------------------------------
// GROUP LOGS BY EMPLOYEE + DATE, THEN CREATE PUNCH INTERVALS
// ---------------------------------------------------------

const groupedLogs = useMemo(() => {
  const groups: Record<string, AttendanceLog[]> = {};

  // First group all punches by employee
  logs.forEach((log) => {
    const deviceId = normalizeDeviceId(log.deviceUserId);

    if (!groups[deviceId]) {
      groups[deviceId] = [];
    }

    groups[deviceId].push(log);
  });

  const result: GroupedAttendance[] = [];

  // ---------------------------------------------------------
  // CREATE INTERVALS
  //
  // Each employee's punches are grouped into work sessions on
  // their planned shifts (see employeeSessions). Inside a session
  // they are paired chronologically:
  //
  // 08:00 → 12:00
  // 12:10 → 16:00
  //
  // Each pair becomes its own table row. A session missing its
  // clock-in or clock-out gets a row that says so.
  // ---------------------------------------------------------

  Object.entries(groups).forEach(([deviceId, employeeLogs]) => {
    employeeSessions(employeeLogs, planning, deviceId).forEach((session) => {
      session.periods.forEach((period, i) => {
        const anchor = (period.clockIn ?? period.clockOut)!;
        const isLast = i === session.periods.length - 1;

        result.push({
          id:
            anchor._id ??
            `${anchor.deviceUserId}-${anchor.timestamp}-${i}`,

          employeeNumber: anchor.employeeNumber ?? deviceId,

          firstName: anchor.firstName,
          lastName: anchor.lastName,

          date: session.workDate,

          clockIn: period.clockIn?.timestamp ?? null,
          clockOut: period.clockOut?.timestamp ?? null,

          // Only these machine logs belong to this interval
          logs: [period.clockIn, period.clockOut].filter(
            (log): log is AttendanceLog => log !== null
          ),
          inLog: period.clockIn,
          outLog: period.clockOut,

          missing: !period.clockIn
            ? "clockIn"
            : !period.clockOut && isLast
            ? session.missing
            : null,
        });
      });

      // Punches left out: a row each, so a manager can check and delete them
      session.extra.forEach((punch, i) => {
        result.push({
          id:
            punch._id ??
            `${punch.deviceUserId}-${punch.timestamp}-extra${i}`,
          employeeNumber: punch.employeeNumber ?? deviceId,
          firstName: punch.firstName,
          lastName: punch.lastName,
          date: session.workDate,
          clockIn: punch.timestamp,
          clockOut: null,
          logs: [punch],
          inLog: punch,
          outLog: null,
          missing: null,
          extra: true,
        });
      });
    });
  });

  const rowTime = (row: GroupedAttendance) =>
    new Date((row.clockIn ?? row.clockOut)!).getTime();

  // Newest intervals first
  // Only the work days asked for: the extra day loaded at the end is there
  // for the night clock-outs of the last day (an unreadable punch stays shown)
  const shown = result.filter(
    (row) => !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || (row.date >= fromDate && row.date <= toDate)
  );

  return shown.sort((a, b) => rowTime(b) - rowTime(a));
}, [logs, planning, fromDate, toDate]);


useEffect(() => {
  loadEmployees();
}, []);



  // ---------------------------------------------------------
  // SEARCH
  // ---------------------------------------------------------

  const getEmployeeLabel = (employee: any) =>
  `${employee.empNumber} — ${employee.LastName ?? employee.lastName ?? ""} ${
    employee.FirstName ?? employee.firstName ?? ""
  }`.trim();

const suggestions = useMemo(() => {
  const q = employeeQuery.toLowerCase().trim();

  if (!q) return employees.slice(0, 50);

  return employees
    .filter((employee) =>
      getEmployeeLabel(employee).toLowerCase().includes(q)
    )
    .slice(0, 50);
}, [employees, employeeQuery]);

useEffect(() => {
  const handleClickOutside = (event: MouseEvent) => {
    if (
      searchBoxRef.current &&
      !searchBoxRef.current.contains(event.target as Node)
    ) {
      setShowSuggestions(false);
    }
  };

  document.addEventListener("mousedown", handleClickOutside);
  return () => document.removeEventListener("mousedown", handleClickOutside);
}, []);

const filteredLogs = useMemo(() => {
  if (selectedEmployee) {
    return groupedLogs.filter(
      (log) =>
        normalizeDeviceId(String(log.employeeNumber)) === selectedEmployee
    );
  }

  const q = employeeQuery.toLowerCase().trim();
  if (!q) return groupedLogs;

  return groupedLogs.filter((log) =>
    `${log.employeeNumber} ${log.lastName ?? ""} ${log.firstName ?? ""}`
      .toLowerCase()
      .includes(q)
  );
}, [groupedLogs, selectedEmployee, employeeQuery]);

  // ---------------------------------------------------------
  // ORDER
  //
  // A column header sorts the list (a second click reverses it). "By
  // employee" lists each employee's days in a block, oldest first, employees
  // by number; a column sort then orders each block.
  // ---------------------------------------------------------
const [sort, setSort] = useState<SortState>(null);

// The row just saved ("employee|day"): highlighted for a few seconds
const [savedRow, setSavedRow] = useState<string | null>(null);
const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
const showSaved = (employeeNumber: string, day: string) => {
  if (savedTimer.current) clearTimeout(savedTimer.current);
  setSavedRow(`${employeeNumber}|${day}`);
  savedTimer.current = setTimeout(() => setSavedRow(null), 5000);
};
useEffect(() => () => {
  if (savedTimer.current) clearTimeout(savedTimer.current);
}, []);
const [byEmployee, setByEmployee] = useState(false);

const sortBy = (key: SortKey) =>
  setSort((current) =>
    current?.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }
  );

const currentLogs = useMemo(() => {
  const rows = [...filteredLogs];
  const columnOrder = (a: GroupedAttendance, b: GroupedAttendance) =>
    sort ? (sort.dir === "asc" ? 1 : -1) * compareBy(sort.key, a, b) : 0;
  if (byEmployee) {
    return rows.sort(
      (a, b) =>
        compareBy("number", a, b) || columnOrder(a, b) || compareBy("date", a, b)
    );
  }
  if (!sort) return rows; // as loaded: newest first
  // Ties keep the newest first
  return rows.sort((a, b) => columnOrder(a, b) || instant(b) - instant(a));
}, [filteredLogs, sort, byEmployee]);

/** Days with punches of each employee in the list (for the "By employee" headers). */
const daysByEmployee = useMemo(() => {
  const days = new Map<string, Set<string>>();
  for (const row of currentLogs) {
    const key = String(row.employeeNumber);
    if (!days.has(key)) days.set(key, new Set());
    if (!row.extra) days.get(key)!.add(row.date);
  }
  return days;
}, [currentLogs]);

  // ---------------------------------------------------------
  // DEVICE STATUS
  // ---------------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    const checkDeviceStatus = async () => {
      try {
        // The API server talks to the machine, not the viewer's computer
        const response = await fetch(
          `${API_BASE_URL}/device/status`,
          {
            cache: "no-store",
          }
        );

        const data = await response.json();

        if (!cancelled) {
          setDeviceStatus(data);
        }
      } catch {
        if (!cancelled) {
          setDeviceStatus({
            connected: false,
            name: "Face Recognition Machine",
          });
        }
      }
    };

    checkDeviceStatus();

    const interval = setInterval(checkDeviceStatus, 30000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  // ---------------------------------------------------------
  // SELECT LOG
  // ---------------------------------------------------------

  const toggleSelected = (id: string) => {
    setSelectedLogs((previous) => {
      const next = new Set(previous);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  };

  const toggleAll = () => {
    if (currentLogs.length === 0) return;

    const allSelected = currentLogs.every((log) =>
      selectedLogs.has(log.id)
    );

    setSelectedLogs((previous) => {
      const next = new Set(previous);

      currentLogs.forEach((log) => {
        if (allSelected) {
          next.delete(log.id);
        } else {
          next.add(log.id);
        }
      });

      return next;
    });
  };

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

 
const deleteSelected = async () => {
  if (selectedLogs.size === 0) {
    toast.warning("Select at least one clock-in record to delete.");
    return;
  }

  const confirmed = await confirmDialog({
    title: t(selectedLogs.size === 1 ? "Delete {n} clock-in record?" : "Delete {n} clock-in records?", { n: selectedLogs.size }),
    message: "Their clock-in and clock-out times will be removed. This can't be undone.",
    confirmLabel: "Delete",
    danger: true,
  });
  if (!confirmed) {
    return;
  }

  try {
    setError(null);
    setLoading(true);

    const errors: string[] = [];
    let deletedCount = 0;

    
for (const id of selectedLogs) {
  const group = groupedLogs.find((log) => log.id === id);

  if (!group) {
    errors.push(`Record ${id} was not found`);
    continue;
  }

  // A grouped row can contain a Clock In and a Clock Out.
  for (const rawLog of group.logs) {
    // Use the MongoDB document ID, NOT deviceLogId.
    const rawId = rawLog._id;

    if (!rawId) {
      errors.push(`A record for ${rawLog.deviceUserId} at ${rawLog.timestamp} has no ID`);
      continue;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/attendance/device-logs/${encodeURIComponent(rawId)}`,
        {
          method: "DELETE",
          cache: "no-store",
        }
      );

      await ensureOk(response);

      deletedCount++;
    } catch (err) {
      console.error("Failed to delete attendance log:", rawId, err);

      errors.push(friendlyError(err));
    }
  }
}


    // Always reload from the database to reflect its actual state (the table stays on its page)
    await loadLogs({ quiet: true });

    if (errors.length > 0) {
      toast.error(
        `${deletedCount} record(s) deleted, ${errors.length} couldn't be deleted. ${errors[0]}`
      );
    } else {
      setSelectedLogs(new Set());
      toast.success(t(selectedLogs.size === 1 ? "{n} clock-in record deleted." : "{n} clock-in records deleted.", { n: selectedLogs.size }));
    }
  } catch (err) {
    console.error("Deletion error:", err);

    toast.error(friendlyError(err, "Couldn't delete the records"));
  } finally {
    setLoading(false);
  }
};


  const loadEmployees = async () => {
  try {
    setLoadingEmployees(true);

    const response = await fetch(
      `${API_BASE_URL}/employees`,
      {
        cache: "no-store",
      }
    );

    await ensureOk(response);

    const data = await response.json();

    const employeeList = Array.isArray(data)
      ? data
      : Array.isArray(data?.data)
      ? data.data
      : [];

    setEmployees(employeeList);
  } catch (err) {
    console.error("Error loading employees:", err);
    setEmployees([]);

    setError(friendlyError(err, "Couldn't load the employees"));
  } finally {
    setLoadingEmployees(false);
  }
};
  // ---------------------------------------------------------
  // ADD PUNCH
  // ---------------------------------------------------------
const addPunch = async () => {
  if (!newPunch.deviceUserId || !newPunch.timestamp) {
    toast.warning("Choose an employee and enter the date and time.");
    return;
  }

  // Prevent duplicate POSTs if the user clicks more than once quickly.
  if (addPunchInFlight.current) return;
  addPunchInFlight.current = true;
  setSavingAddPunch(true);

  try {
    const employeeNumber = normalizeDeviceId(newPunch.deviceUserId);

// The form holds "YYYY-MM-DDTHH:MM" in Algerian time (the time the table
// shows). The conversion to ISO gives a UTC timestamp ending in Z.
const timestamp = new Date(`${newPunch.timestamp}:00${ALGIERS_OFFSET}`);

if (Number.isNaN(timestamp.getTime())) {
  toast.warning("The date and time aren't valid.");
  return;
}


    // ---------------------------------------------------------
    // 1. CREATE THE ATTENDANCE / MACHINE PUNCH
    // ---------------------------------------------------------

    const response = await fetch(
      `${API_BASE_URL}/attendance/device-logs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          deviceUserId: employeeNumber,
          timestamp: timestamp.toISOString(),
          processed: false,
          punchType: newPunch.punchType,
        }),
      }
    );

    const result = await response.json();

    if (!response.ok || result?.status === "error") {
      throw new Error(
        result?.message || "The clock-in couldn't be saved"
      );
    }

    console.log("Punch created:", result);

    // ---------------------------------------------------------
    // 2-3. RELOAD ALL PUNCHES FOR THIS EMPLOYEE + WORK DAY
    // ---------------------------------------------------------

    // The work session the new punch belongs to (on the planned shift): a
    // punch after midnight can close the night shift of the day before.
    const session = await loadSessionOf(
      employeeNumber,
      timestamp.toISOString()
    );

    if (!session) {
      throw new Error(
        "The clock-in was saved, but no records were found for this employee."
      );
    }

    const workDate = session.workDate;

    // A missing clock-in stays empty: it isn't replaced by the clock-out
    const clockIn = session.clockIn
      ? formatTime(session.clockIn.timestamp)
      : null;
    const clockOut = session.clockOut
      ? formatTime(session.clockOut.timestamp)
      : null;

    console.log("Manual punch worktime:", {
      employeeNumber,
      workDate,
      clockIn,
      clockOut,
    });

    // ---------------------------------------------------------
    // 4. FIND THE EMPLOYEE
    // ---------------------------------------------------------

    const employeesResponse = await fetch(
      `${API_BASE_URL}/employees`,
      {
        cache: "no-store",
      }
    );

    await ensureOk(employeesResponse);

    const employeesData = await employeesResponse.json();

    const employees = Array.isArray(employeesData)
      ? employeesData
      : Array.isArray(employeesData?.data)
      ? employeesData.data
      : [];

    const employee = employees.find(
      (emp: any) =>
        normalizeDeviceId(String(emp.empNumber)) ===
        employeeNumber
    );

    if (!employee) {
      throw new Error(
        t("No employee has the number {n}.", { n: employeeNumber })
      );
    }

    // ---------------------------------------------------------
    // 5. GET SHIFTS
    // ---------------------------------------------------------

    const shiftsResponse = await fetch(
      `${API_BASE_URL}/shifts`,
      {
        cache: "no-store",
      }
    );

    await ensureOk(shiftsResponse);

    const shiftsData = await shiftsResponse.json();

    const shifts = Array.isArray(shiftsData)
      ? shiftsData
      : Array.isArray(shiftsData?.data)
      ? shiftsData.data
      : [];

    // ---------------------------------------------------------
    // 6. GET PLANNING FOR THIS EMPLOYEE + DATE
    // ---------------------------------------------------------

    const planningResponse = await fetch(
      `${API_BASE_URL}/planning?planDate=${encodeURIComponent(
        workDate
      )}`,
      {
        cache: "no-store",
      }
    );

    await ensureOk(planningResponse);

    const planningData = await planningResponse.json();

    const planning = Array.isArray(planningData)
      ? planningData
      : Array.isArray(planningData?.data)
      ? planningData.data
      : [];

    const employeePlanning = planning.find((p: any) => {
      const planningEmployeeId =
        typeof p.empId === "object"
          ? p.empId?._id
          : p.empId;

      return (
        String(planningEmployeeId) ===
        String(employee._id)
      );
    });

    // Warn only when the employee has no planning entry for this date.
    if (!employeePlanning) {
      toast.warning(
        t("Employee {n} isn't in the planning on {date}. The clock-in is saved, but lateness and overtime can't be calculated.", { n: employeeNumber, date: workDate })
      );
    }

    // ---------------------------------------------------------
    // 7. FIND THE ASSIGNED SHIFT
    // ---------------------------------------------------------

    let shift: any = null;

    if (employeePlanning) {
      const planningShiftId =
        typeof employeePlanning.shiftId === "object"
          ? employeePlanning.shiftId?._id
          : employeePlanning.shiftId;

      shift = shifts.find(
        (s: any) =>
          String(s._id) === String(planningShiftId) ||
          String(s.shift_id) === String(planningShiftId)
      );
    }

const shiftId = shift
  ? String(shift._id ?? shift.shift_id)
  : null;

const shiftStart = shift ? shiftTime(shift, "start") : "00:00";

const shiftEnd = shift ? shiftTime(shift, "end") : "00:00";

// L'employé peut travailler même sans planning ni shift.
// Dans ce cas, on conservera le retard et l'overtime à 0.


    // ---------------------------------------------------------
    // 8. CALCULATE WORK HOURS
    // ---------------------------------------------------------

    const workMinutes = sessionMinutes(session);

    const workHours =
      `${String(Math.floor(workMinutes / 60)).padStart(
        2,
        "0"
      )}:${String(workMinutes % 60).padStart(2, "0")}`;

    // ---------------------------------------------------------
    // 9. CALCULATE DELAY
    // ---------------------------------------------------------

   
let lateMinutes = 0;

if (shift && clockIn) {
  const [inH, inM] = clockIn
    .slice(0, 5)
    .split(":")
    .map(Number);

  const [startH, startM] = shiftStart
    .split(":")
    .map(Number);

  lateMinutes = Math.max(
    0,
    inH * 60 + inM - (startH * 60 + startM)
  );
}


    // ---------------------------------------------------------
    // 10. CALCULATE OVERTIME
    // ---------------------------------------------------------

  
let overtimeMinutes = 0;

if (shift && clockOut && clockOut !== "—") {
  const [outH, outM] = clockOut
    .slice(0, 5)
    .split(":")
    .map(Number);

  const [startH, startM] = shiftStart
    .split(":")
    .map(Number);

  const [endH, endM] = shiftEnd
    .split(":")
    .map(Number);

  let actualOut = outH * 60 + outM;
  let expectedEnd = endH * 60 + endM;

  // Shift qui se termine le lendemain
  if (expectedEnd < startH * 60 + startM) {
    expectedEnd += 1440;

    if (actualOut < startH * 60 + startM) {
      actualOut += 1440;
    }
  }

  overtimeMinutes = Math.max(
    0,
    actualOut - expectedEnd
  );
}


    // ---------------------------------------------------------
    // 11. CREATE / UPDATE WORKTIME
    // ---------------------------------------------------------

    // Keep the day's payroll fields: the form's values replace them only
    // when they were filled in (left at 0, the saved values stay).
    const existingWorktimes = await getWorktimesByDate(workDate);

    const existingWorktime = existingWorktimes.find(
      (item) =>
        Number(item.emp_id) ===
        Number(employee.num ?? employee.empNumber)
    );

    const worktimePayload = {
      // Use the employee internal numeric ID for worktime.emp_id.
      emp_id: Number(employee.num ?? employee.empNumber),

      // IMPORTANT:
      // Mongo shift IDs are strings/ObjectIds.
      shift_id: shiftId,
      work_date: workDate,

      clock_in: clockIn,
      clock_out: clockOut,

      late_minutes: String(lateMinutes),
      overtime_minutes: String(overtimeMinutes),

      work_hours: workHours,

      consomation:
        Number(newPunch.consomation) || existingWorktime?.consomation || 0,
      penalty: Number(newPunch.penalty) || existingWorktime?.penalty || 0,
      bonus: Number(newPunch.bonus) || existingWorktime?.bonus || 0,

      absent: false,
      absent_comment: "",
    };

    console.log(
      "Saving manual punch to worktime:",
      worktimePayload
    );

    // shift_id can be null for an employee who was not scheduled.
    // The backend and WorktimePayload type must also allow null.
    await upsertWorktime(
      worktimePayload as any,
      existingWorktime?._id ?? null,
      "edit"
    );

    // ---------------------------------------------------------
    // 12. RELOAD UI
    // ---------------------------------------------------------

    setShowAddModal(false);

    setNewPunch({
      deviceUserId: "",
      timestamp: "",
      punchType: "in",
      consomation: 0,
      penalty: 0,
      bonus: 0,
    });

    // Only this employee's punches around the new one are read again
    await refreshAround(employeeNumber, timestamp.toISOString());

    toast.success(
      clockOut
        ? "Clock-in added. Worked hours updated with the clock-in and clock-out."
        : "Clock-in added. Worked hours will be calculated after the clock-out."
    );
  } catch (err) {
    console.error(
      "Error adding punch:",
      err
    );

    toast.error(friendlyError(err, "Couldn't add the clock-in"));
  } finally {
    addPunchInFlight.current = false;
    setSavingAddPunch(false);
  }
};





const saveEditedPunch = async () => {
  if (!editingPunch) return;

  const { logId, value, mode } = editingPunch;
  // What the manager is entering: a clock-in or a clock-out, as they chose
  const punchType =
    editingPunch.punchType ??
    (mode === "add-clock-in" ? "in" : mode === "add-clock-out" ? "out" : undefined);

  if (!value) {
    toast.warning("Enter a time.");
    return;
  }

  // For an existing punch, use its own log.
  // For a missing clock-out, use the existing clock-in log,
  // and for a missing clock-in, the existing clock-out log.
  const rawLog =
    mode === "edit"
      ? logs.find((item) => item._id === logId)
      : logs.find(
          (item) =>
            item._id ===
            (mode === "add-clock-in"
              ? editingPunch.clockOutLogId
              : editingPunch.clockInLogId)
        );

  if (!rawLog?._id) {
    toast.error("This clock-in record no longer exists. Refresh the page and try again.");
    return;
  }

  // The work day of the row (a clock-out after midnight belongs to the day
  // of its clock-in)
  const rowDate =
    editingPunch.workDate ?? algiersDate(rawLog.timestamp);

  const employeeNumber = normalizeDeviceId(
    editingPunch.deviceUserId ?? rawLog.deviceUserId
  );

// The time is picked in Algerian time, as the table shows it. An edited
// punch stays on its own day; a missing clock-out earlier than its
// clock-in is after midnight, on the next day.
let timestamp =
  mode === "edit"
    ? algiersTimestamp(algiersDate(rawLog.timestamp), value)
    : algiersTimestamp(rowDate, value);

if (
  mode === "add-clock-out" &&
  new Date(timestamp).getTime() < new Date(rawLog.timestamp).getTime()
) {
  timestamp = algiersTimestamp(addDays(rowDate, 1), value);
}

// A clock-out changed to a time earlier than its clock-in is after midnight:
// 23:45 changed to 00:00 is the next day's 00:00, not the morning before
if (mode === "edit" && punchType === "out") {
  const clockIn = logs.find((item) => item._id === editingPunch.clockInLogId);
  if (clockIn) {
    const inDay = algiersDate(clockIn.timestamp);
    timestamp = algiersTimestamp(inDay, value);
    if (new Date(timestamp).getTime() <= new Date(clockIn.timestamp).getTime()) {
      timestamp = algiersTimestamp(addDays(inDay, 1), value);
    }
  }
}

// A missing clock-in later than its clock-out was the day before
if (
  mode === "add-clock-in" &&
  new Date(timestamp).getTime() > new Date(rawLog.timestamp).getTime()
) {
  timestamp = algiersTimestamp(addDays(rowDate, -1), value);
}
  try {
    setSavingPunch(true);
    setError(null);

    // 1. Edit an existing punch OR create the missing clock-out.
    const response = await fetch(
      mode === "edit"
        ? `${API_BASE_URL}/attendance/device-logs/${encodeURIComponent(logId!)}`
        : `${API_BASE_URL}/attendance/device-logs`,
      {
        method: mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "edit"
            ? { timestamp, ...(punchType ? { punchType } : {}) }
            : {
                deviceUserId: employeeNumber,
                timestamp,
                processed: false,
                punchType,
              }
        ),
      }
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok || result?.status === "error") {
      throw new Error(
        result?.message ||
          (mode === "edit"
            ? "The clock-in couldn't be changed"
            : mode === "add-clock-in"
            ? "The clock-in couldn't be added"
            : "The clock-out couldn't be added")
      );
    }

    // 1b. The row's other time, when the manager changed it too: placed on the
    // right side of the first one (a clock-out after its clock-in, a clock-in
    // before its clock-out), across midnight if needed
    const other = editingPunch.other;
    if (other && other.value && other.value !== other.original) {
      const firstAt = new Date(timestamp).getTime();
      const firstDay = algiersDate(timestamp);
      let otherTimestamp = algiersTimestamp(firstDay, other.value);
      if (other.punchType === "out" && new Date(otherTimestamp).getTime() <= firstAt) {
        otherTimestamp = algiersTimestamp(addDays(firstDay, 1), other.value);
      }
      if (other.punchType === "in" && new Date(otherTimestamp).getTime() >= firstAt) {
        otherTimestamp = algiersTimestamp(addDays(firstDay, -1), other.value);
      }
      const otherResponse = await fetch(
        other.logId
          ? `${API_BASE_URL}/attendance/device-logs/${encodeURIComponent(other.logId)}`
          : `${API_BASE_URL}/attendance/device-logs`,
        {
          method: other.logId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            other.logId
              ? { timestamp: otherTimestamp, punchType: other.punchType }
              : { deviceUserId: employeeNumber, timestamp: otherTimestamp, processed: false, punchType: other.punchType }
          ),
        }
      );
      const otherResult = await otherResponse.json().catch(() => ({}));
      if (!otherResponse.ok || otherResult?.status === "error") {
        throw new Error(
          otherResult?.message ||
            (other.punchType === "in" ? "The clock-in couldn't be changed" : "The clock-out couldn't be changed")
        );
      }
    }

    // 2. Reload the work session of the saved punch (its planned shift).
    const session = await loadSessionOf(employeeNumber, timestamp);

    if (!session) {
      throw new Error("No records were found to recalculate the worked hours.");
    }

    const workDate = session.workDate;

    // 3. The session's first Clock In and last Clock Out; a missing one stays empty.
    const clockIn = session.clockIn
      ? formatTime(session.clockIn.timestamp)
      : null;

    const clockOut = session.clockOut
      ? formatTime(session.clockOut.timestamp)
      : null;

    // 4. Fetch the employee.
    const employeesResponse = await fetch(`${API_BASE_URL}/employees`, {
      cache: "no-store",
    });

    await ensureOk(employeesResponse);

    const employeesData = await employeesResponse.json();

    const employeeList = Array.isArray(employeesData)
      ? employeesData
      : Array.isArray(employeesData?.data)
      ? employeesData.data
      : [];

    const employee = employeeList.find(
      (emp: any) =>
        normalizeDeviceId(String(emp.empNumber)) === employeeNumber
    );

    if (!employee) {
      throw new Error(t("No employee has the number {n}.", { n: employeeNumber }));
    }

    // 5. Fetch shifts.
    const shiftsResponse = await fetch(`${API_BASE_URL}/shifts`, {
      cache: "no-store",
    });

    await ensureOk(shiftsResponse);

    const shiftsData = await shiftsResponse.json();

    const shifts = Array.isArray(shiftsData)
      ? shiftsData
      : Array.isArray(shiftsData?.data)
      ? shiftsData.data
      : [];

    // 6. Fetch the employee's planning.
    const planningResponse = await fetch(
      `${API_BASE_URL}/planning?planDate=${encodeURIComponent(workDate)}`,
      { cache: "no-store" }
    );

    await ensureOk(planningResponse);

    const planningData = await planningResponse.json();

    const planningList = Array.isArray(planningData)
      ? planningData
      : Array.isArray(planningData?.data)
      ? planningData.data
      : [];

    const employeePlanning = planningList.find((p: any) => {
      const planningEmployeeId =
        typeof p.empId === "object" ? p.empId?._id : p.empId;

      return String(planningEmployeeId) === String(employee._id);
    });

    // A missing planning entry is different from a missing shift.
    // Show the warning only when the employee is not scheduled.
    if (!employeePlanning) {
      toast.warning(
        t("Employee {n} isn't in the planning on {date}. The clock-in is saved, but lateness and overtime can't be calculated.", { n: employeeNumber, date: workDate })
      );
    }

    const planningShiftId = employeePlanning
      ? typeof employeePlanning.shiftId === "object"
        ? employeePlanning.shiftId?._id
        : employeePlanning.shiftId
      : null;

    const shift = employeePlanning
      ? shifts.find(
          (s: any) =>
            String(s._id) === String(planningShiftId) ||
            String(s.shift_id) === String(planningShiftId)
        )
      : null;

    const shiftId = shift
      ? String(shift._id ?? shift.shift_id)
      : null;

    const shiftStart = shift ? shiftTime(shift, "start") : "00:00";

    const shiftEnd = shift ? shiftTime(shift, "end") : "00:00";

    // 7. Recalculate work hours (the periods, without the breaks between them).
    const workMinutes = sessionMinutes(session);

    const workHours =
      `${String(Math.floor(workMinutes / 60)).padStart(2, "0")}:` +
      `${String(workMinutes % 60).padStart(2, "0")}`;

    // 8. Recalculate delay.
    let lateMinutes = 0;

if (shift && clockIn) {
  const [inH, inM] = clockIn
    .slice(0, 5)
    .split(":")
    .map(Number);

  const [startH, startM] = shiftStart
    .split(":")
    .map(Number);

  lateMinutes = Math.max(
    0,
    inH * 60 + inM - (startH * 60 + startM)
  );
}
    // 9. Recalculate overtime.
   let overtimeMinutes = 0;

if (shift && clockOut && clockOut !== "—") {
  const [outH, outM] = clockOut
    .slice(0, 5)
    .split(":")
    .map(Number);

  const [startH, startM] = shiftStart
    .split(":")
    .map(Number);

  const [endH, endM] = shiftEnd
    .split(":")
    .map(Number);

  let actualOut = outH * 60 + outM;
  let expectedEnd = endH * 60 + endM;

  // Gérer les shifts qui se terminent le lendemain
  if (expectedEnd < startH * 60 + startM) {
    expectedEnd += 1440;

    if (actualOut < startH * 60 + startM) {
      actualOut += 1440;
    }
  }

  overtimeMinutes = Math.max(
    0,
    actualOut - expectedEnd
  );
}

    // 10. Update the worktime while preserving payroll fields.
    const existingWorktimes = await getWorktimesByDate(workDate);

    const existingWorktime = existingWorktimes.find(
      (item) =>
        Number(item.emp_id) ===
        Number(employee.num ?? employee.empNumber)
    );

    const worktimePayload = {
      emp_id: Number(employee.num ?? employee.empNumber),
shift_id: shiftId,
      work_date: workDate,
      clock_in: clockIn,
      clock_out: clockOut,
      work_hours: workHours,
      late_minutes: String(lateMinutes),
      overtime_minutes: String(overtimeMinutes),

      consomation: existingWorktime?.consomation ?? 0,
      penalty: existingWorktime?.penalty ?? 0,
      bonus: existingWorktime?.bonus ?? 0,
      absent: existingWorktime?.absent ?? false,
      absent_comment: existingWorktime?.absent_comment ?? "",
    };

    // shift_id can be null for an employee who was not scheduled.
    // The backend and WorktimePayload type must also allow null.
    await upsertWorktime(
      worktimePayload as any,
      existingWorktime?._id ?? null,
      "edit"
    );

    // 11. Refresh this employee's punches around the change, without reloading the table
    setEditingPunch(null);
    await refreshAround(employeeNumber, timestamp);
    // The saved row stands out for a few seconds
    showSaved(employeeNumber, workDate);

    toast.success(
      t("Worked {hours}, late {late} min, overtime {overtime} min.", { hours: workHours, late: lateMinutes, overtime: overtimeMinutes }) +
        (!employeePlanning ? " " + t("This employee wasn't in the planning.") : ""),
      mode === "edit"
        ? t("Clock-in updated")
        : mode === "add-clock-in"
        ? t("Clock-in added")
        : t("Clock-out added")
    );
  } catch (err) {
    console.error("Error updating punch and worktime:", err);

    toast.error(friendlyError(err, "Couldn't update the clock-in"));
  } finally {
    setSavingPunch(false);
  }
};

  // ---------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------

  return (
    <div className="min-h-screen bg-white p-5">

      {/* HEADER */}
      <div className="mb-4">
        <h1 className="text-xl font-semibold text-gray-700">
          {t("Clock-in history")}
        </h1>
      </div>

      {/* FILTER BAR */}
      <div className="mb-3 flex items-center gap-2 flex-wrap">

       {/* FROM */}
<div>
  <DateInput value={fromDate} max={toDate} onChange={setFromDate} className="h-9 w-32" />
</div>

<span className="text-gray-500">→</span>

{/* TO */}
<div>
  <DateInput value={toDate} min={fromDate} onChange={setToDate} className="h-9 w-32" />
</div>

        {/* EMPLOYEE FILTER */}
{/* EMPLOYEE SEARCH WITH SUGGESTIONS */}
<div className="relative ml-2" ref={searchBoxRef}>
  <div className="flex h-9">
    <input
      type="text"
      placeholder={t("Search for an employee…")}
      value={employeeQuery}
      onChange={(e) => {
        setEmployeeQuery(e.target.value);
        setSelectedEmployee("");
        setShowSuggestions(true);
      }}
      onFocus={() => setShowSuggestions(true)}
      className="w-64 rounded-l-md border border-gray-300 px-3 text-sm outline-none focus:border-blue-400"
    />

    <button
      type="button"
      onClick={() => {
        setEmployeeQuery("");
        setSelectedEmployee("");
        setShowSuggestions(false);
      }}
      title={t("Clear")}
      className="rounded-r-md border border-l-0 border-gray-300 bg-gray-100 px-3 text-sm text-gray-600 hover:bg-gray-200"
    >
      ✕
    </button>
  </div>

  {showSuggestions && (
    <ul className="absolute left-0 top-10 z-30 max-h-64 w-72 overflow-auto rounded-md border border-gray-200 bg-white shadow-lg">
      {loadingEmployees ? (
        <li className="px-3 py-2 text-sm text-gray-400">{t("Loading…")}</li>
      ) : suggestions.length === 0 ? (
        <li className="px-3 py-2 text-sm text-gray-400">{t("No employee found")}</li>
      ) : (
        suggestions.map((employee) => (
          <li
            key={employee._id ?? employee.empNumber}
            onClick={() => {
              setSelectedEmployee(
                normalizeDeviceId(String(employee.empNumber))
              );
              setEmployeeQuery(getEmployeeLabel(employee));
              setShowSuggestions(false);
            }}
            className="cursor-pointer px-3 py-2 text-sm text-gray-700 hover:bg-blue-50"
          >
            {getEmployeeLabel(employee)}
          </li>
        ))
      )}
    </ul>
  )}
</div>
</div>
      {/* DEVICE STATUS */}
      {deviceStatus && (
        <div className="mb-3 text-xs text-gray-500">
          {t("Machine:")}{" "}
          <span
            className={
              deviceStatus.connected
                ? "font-medium text-green-600"
                : "font-medium text-red-500"
            }
          >
            {deviceStatus.connected
              ? t("Connected")
              : t("Disconnected")}
          </span>
        </div>
      )}

      {/* ACTION BAR */}
      <div className="mb-4 flex gap-2">

        <button
onClick={() => {
  setShowAddModal(true);
  loadEmployees();
}}          className="
            rounded-md
            bg-[#c98573]
            px-5
            py-2
            text-sm
            font-medium
            text-white
            shadow-sm
            hover:bg-[#b87565]
          "
        >
          {t("Add clock-in")}
        </button>

        <button
          onClick={deleteSelected}
          className="
            rounded-md
            bg-[#c98573]
            px-5
            py-2
            text-sm
            font-medium
            text-white
            shadow-sm
            hover:bg-[#b87565]
          "
        >
          🗑 {t("Delete")}
        </button>

        {/* ORDER: every employee's days in a block, then the next employee */}
        <button
          type="button"
          onClick={() => setByEmployee((on) => !on)}
          aria-pressed={byEmployee}
          className={`rounded-md border px-5 py-2 text-sm font-medium shadow-sm ${
            byEmployee
              ? "border-[#c98b7b] bg-[#c98b7b] text-white hover:bg-[#b87565]"
              : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
          }`}
        >
          {t("By employee")}
        </button>
        {sort && (
          <button
            type="button"
            onClick={() => setSort(null)}
            className="rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-600 hover:bg-gray-50"
          >
            {t("Default order")}
          </button>
        )}

      </div>

      {/* ERROR */}
      {error && (
        <LoadError
          className="mb-4"
          title={t("Something didn't load")}
          message={error}
          onRetry={() => {
            setError(null);
            loadLogs();
            loadEmployees();
          }}
        />
      )}

      {/* TABLE */}
           {/* TABLE */}
      <div className="overflow-hidden rounded-md border border-gray-200">

        <div className="max-h-[70vh] overflow-auto">

          <table className="w-full min-w-[1000px] border-collapse">

            <thead className="sticky top-0 z-10">
              <tr className="bg-[#e5edf7] text-gray-600">
                {/* SELECT */}
                <th className="w-10 border-b border-gray-200 px-3 py-2 text-center">
                  <input
                    type="checkbox"
                    checked={
                      currentLogs.length > 0 &&
                      currentLogs.every((log) =>
                        selectedLogs.has(log.id)
                      )
                    }
                    onChange={toggleAll}
                  />
                </th>

                {/* EMPLOYEE NUMBER */}
                <SortHeader column="number" label={t("Number")} sort={sort} onSort={sortBy} />

                {/* LAST NAME */}
                <SortHeader column="lastName" label={t("Last name")} sort={sort} onSort={sortBy} />

                {/* FIRST NAME */}
                <SortHeader column="firstName" label={t("First name")} sort={sort} onSort={sortBy} />

                {/* DATE */}
                <SortHeader column="date" label={t("Date")} sort={sort} onSort={sortBy} />

                {/* CLOCK IN */}
                <SortHeader column="clockIn" label={t("Clock In")} sort={sort} onSort={sortBy} />

                {/* CLOCK OUT */}
                <SortHeader column="clockOut" label={t("Clock Out")} sort={sort} onSort={sortBy} />

                {/* STATUS */}
                <SortHeader column="status" label={t("Status")} sort={sort} onSort={sortBy} />

              </tr>
            </thead>

            <tbody>

              {loading ? (

                <tr>
                  <td
                    colSpan={8}
                    className="py-10 text-center text-sm text-gray-400"
                  >
                    {t("Loading clock-in records…")}
                  </td>
                </tr>

              ) : currentLogs.length === 0 ? (

                <tr>
                  <td
                    colSpan={8}
                    className="py-10 text-center text-sm text-gray-400"
                  >
                    {t("No clock-in records in this period.")}
                  </td>
                </tr>

              ) : (

                currentLogs.map((log, index) => {
                  const isSaved = (row: GroupedAttendance) =>
                    !row.extra && savedRow === `${normalizeDeviceId(String(row.employeeNumber))}|${row.date}`;
                  // "By employee": a header line before each employee's block
                  const firstOfEmployee =
                    byEmployee &&
                    (index === 0 ||
                      String(currentLogs[index - 1].employeeNumber) !== String(log.employeeNumber));

                  return (
                    <React.Fragment key={log.id}>
                    {firstOfEmployee && (
                      <tr className="bg-[#eef3fa]">
                        <td colSpan={8} className="border-b border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700">
                          {log.employeeNumber} — {log.lastName ?? ""} {log.firstName ?? ""}
                          <span className="ml-2 text-xs font-normal text-gray-500">
                            {t("{n} days", { n: daysByEmployee.get(String(log.employeeNumber))?.size ?? 0 })}
                          </span>
                        </td>
                      </tr>
                    )}
                    <tr
                      className={`
                        ${
                          isSaved(log)
                            ? "bg-green-50 ring-2 ring-inset ring-green-300 transition-colors"
                            : index % 2 === 0
                            ? "bg-white"
                            : "bg-gray-50/50"
                        }
                        hover:bg-blue-50
                      `}
                    >

                      {/* SELECT */}
                      <td className="border-b border-gray-100 px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={selectedLogs.has(log.id)}
                          onChange={() =>
                            toggleSelected(log.id)
                          }
                        />
                      </td>

                      {/* EMPLOYEE NUMBER */}
                      <td className="border-b border-gray-100 px-4 py-2 text-sm text-gray-700">
                        {log.employeeNumber}
                      </td>

                      {/* LAST NAME */}
                      <td className="border-b border-gray-100 px-4 py-2 text-sm text-gray-700">
                        {log.lastName ?? "—"}
                      </td>

                      {/* FIRST NAME */}
                      <td className="border-b border-gray-100 px-4 py-2 text-sm text-gray-700">
                        {log.firstName ?? "—"}
                      </td>

                      {/* DATE */}
                      <td className="border-b border-gray-100 px-4 py-2 text-sm text-gray-700">
                        {formatWorkDay(log)}
                      </td>

                      {/* CLOCK IN */}
                     <td className="border-b border-gray-100 px-4 py-2 text-sm font-medium text-gray-700">
  {editingPunch?.rowId === log.id && editingPunch.other?.punchType === "in" ? (
    // The row's other time, changeable in the same save
    <TimeSelect
      label={t("Clock In")}
      value={editingPunch.other.value}
      disabled={savingPunch}
      onChange={(v) =>
        setEditingPunch((prev) => (prev?.other ? { ...prev, other: { ...prev.other, value: v } } : prev))
      }
      className="px-1 py-1 text-xs"
    />
  ) : editingPunch?.mode === "add-clock-in" &&
  log.outLog &&
  editingPunch.clockOutLogId === log.outLog._id ? (
    <div className="flex items-center gap-1">
      <TimeSelect
        value={editingPunch.value}
        disabled={savingPunch}
        onChange={(v) =>
          setEditingPunch((prev) => (prev ? { ...prev, value: v } : prev))
        }
        className="px-1 py-1 text-xs"
      />

      <button
        onClick={saveEditedPunch}
        disabled={savingPunch}
        className="rounded-md bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
      >
        {savingPunch ? t("Saving…") : t("Save")}
      </button>

      <button
        onClick={() => setEditingPunch(null)}
        disabled={savingPunch}
        className="rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
      >
        {t("Cancel")}
      </button>
    </div>
  ) : !log.inLog ? (
    // The clock-in is missing: the machine only has the clock-out
    <button
      type="button"
      onClick={() => {
        const clockOutLog = log.outLog;
        if (!clockOutLog?._id) return;

        setEditingPunch({
          logId: null,
          value: "",
          mode: "add-clock-in",
          clockOutLogId: clockOutLog._id,
          deviceUserId: normalizeDeviceId(clockOutLog.deviceUserId),
          workDate: log.date,
          rowId: log.id,
          other: { logId: clockOutLog._id, value: formatTime(clockOutLog.timestamp), original: formatTime(clockOutLog.timestamp), punchType: "out" },
        });
      }}
      title={t("Tap to add a clock-in")}
      aria-label={t("Tap to add a clock-in")}
      className="inline-flex cursor-pointer rounded-md border border-dashed border-red-300 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 hover:ring-2 hover:ring-red-200"
    >
      —
    </button>
  ) : editingPunch?.mode === "edit" && editingPunch.logId === log.inLog._id ? (
    <div className="flex items-center gap-1">
      
<TimeSelect
  value={editingPunch?.value ?? ""}
  disabled={savingPunch}
  onChange={(v) =>
    setEditingPunch((prev) => (prev ? { ...prev, value: v } : prev))
  }
  className="px-1 py-1 text-xs"
/>


      <button
        onClick={saveEditedPunch}
        disabled={savingPunch}
        className="rounded-md bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
      >
        {savingPunch ? t("Saving…") : t("Save")}
      </button>

      <button
        onClick={() => setEditingPunch(null)}
        disabled={savingPunch}
        className="rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
      >
        {t("Cancel")}
      </button>
    </div>
  ) : (
    <button
      type="button"
      onClick={() => {
        const rawLog = log.inLog;

        if (!rawLog?._id) return;

        // Start from the Algerian time shown in the table, not the UTC time
        setEditingPunch({
  logId: rawLog._id!,
  value: formatTime(rawLog.timestamp),
  mode: "edit",
  // Edited in the Clock in column: it is a clock-in (a punch left out stays as it was)
  punchType: log.extra ? undefined : "in",
  workDate: log.date,
  rowId: log.id,
  // A punch left out has no clock-out to go with it
  other: log.extra
    ? undefined
    : {
        logId: log.outLog?._id ?? null,
        value: log.outLog ? formatTime(log.outLog.timestamp) : "",
        original: log.outLog ? formatTime(log.outLog.timestamp) : "",
        punchType: "out",
      },
});
      }}
      title={t("Tap to edit")}
      className="inline-flex cursor-pointer rounded-md bg-green-100 px-2 py-1 text-xs font-medium text-green-700 hover:ring-2 hover:ring-green-300"
    >
      {formatTime(log.inLog.timestamp)}
    </button>
  )}
</td>

                      {/* CLOCK OUT */}
                     
<td className="border-b border-gray-100 px-4 py-2 text-sm font-medium text-gray-700">
  {editingPunch?.rowId === log.id && editingPunch.other?.punchType === "out" ? (
    // The row's other time, changeable in the same save
    <TimeSelect
      label={t("Clock Out")}
      value={editingPunch.other.value}
      disabled={savingPunch}
      onChange={(v) =>
        setEditingPunch((prev) => (prev?.other ? { ...prev, other: { ...prev.other, value: v } } : prev))
      }
      className="px-1 py-1 text-xs"
    />
  ) : editingPunch?.mode === "add-clock-out" &&
  log.inLog &&
  editingPunch.clockInLogId === log.inLog._id ? (
    <div className="flex items-center gap-1">
      <TimeSelect
        value={editingPunch.value}
        disabled={savingPunch}
        onChange={(v) =>
          setEditingPunch((prev) => (prev ? { ...prev, value: v } : prev))
        }
        className="px-1 py-1 text-xs"
      />

      <button
        onClick={saveEditedPunch}
        disabled={savingPunch}
        className="rounded-md bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
      >
        {savingPunch ? t("Saving…") : t("Save")}
      </button>

      <button
        onClick={() => setEditingPunch(null)}
        disabled={savingPunch}
        className="rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
      >
        {t("Cancel")}
      </button>
    </div>
  ) : log.outLog ? (
    editingPunch?.mode === "edit" &&
    editingPunch.logId === log.outLog._id ? (
      <div className="flex items-center gap-1">
        <TimeSelect
          value={editingPunch.value}
          disabled={savingPunch}
          onChange={(v) =>
            setEditingPunch((prev) => (prev ? { ...prev, value: v } : prev))
          }
          className="px-1 py-1 text-xs"
        />

        <button
          onClick={saveEditedPunch}
          disabled={savingPunch}
          className="rounded-md bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
        >
          {savingPunch ? t("Saving…") : t("Save")}
        </button>

        <button
          onClick={() => setEditingPunch(null)}
          disabled={savingPunch}
          className="rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
        >
          {t("Cancel")}
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => {
          const rawLog = log.outLog;
          if (!rawLog?._id) return;

          // Start from the Algerian time shown in the table, not the UTC time
          setEditingPunch({
            logId: rawLog._id,
            value: formatTime(rawLog.timestamp),
            mode: "edit",
            // Edited in the Clock out column: it is a clock-out
            punchType: "out",
            // Its clock-in: the new time is placed after it (see saveEditedPunch)
            clockInLogId: log.inLog?._id,
            workDate: log.date,
            rowId: log.id,
            other: {
              logId: log.inLog?._id ?? null,
              value: log.inLog ? formatTime(log.inLog.timestamp) : "",
              original: log.inLog ? formatTime(log.inLog.timestamp) : "",
              punchType: "in",
            },
          });
        }}
        title={t("Tap to edit")}
        className="inline-flex cursor-pointer rounded-md bg-blue-100 px-2 py-1 text-xs font-medium text-blue-700 hover:ring-2 hover:ring-blue-300"
      >
        {formatTime(log.outLog.timestamp)}
      </button>
    )
  ) : log.extra ? (
    // An extra punch has no clock-out: it is deleted, not completed
    <span className="text-xs text-gray-400">—</span>
  ) : (
    <button
      type="button"
      onClick={() => {
        const clockInLog = log.inLog;
        if (!clockInLog?._id) return;

        setEditingPunch({
          logId: null,
          value: "",
          mode: "add-clock-out",
          clockInLogId: clockInLog._id,
          deviceUserId: normalizeDeviceId(clockInLog.deviceUserId),
          workDate: log.date,
          rowId: log.id,
          other: { logId: clockInLog._id, value: formatTime(clockInLog.timestamp), original: formatTime(clockInLog.timestamp), punchType: "in" },
        });
      }}
      title={t("Tap to add a clock-out")}
      aria-label={t("Tap to add a clock-out")}
      className="inline-flex cursor-pointer rounded-md border border-dashed border-orange-300 px-2 py-1 text-xs font-medium text-orange-600 hover:bg-orange-50 hover:ring-2 hover:ring-orange-200"
    >
      —
    </button>
  )}
</td>

 {/* STATUS */}
<td className="border-b border-gray-100 px-4 py-2">
  {isSaved(log) && (
    <span role="status" className="mr-2 inline-flex rounded-md bg-green-600 px-2 py-1 text-xs font-semibold text-white">
      ✓ {t("Saved")}
    </span>
  )}
  {log.extra ? (
    // Left out of the clock-ins and clock-outs: probably a mistake to delete
    <span
      title={t("Not counted: delete it if it was a mistake")}
      className="inline-flex rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800"
    >
      {t("Extra punch")}
    </span>
  ) : log.missing ? (
    // A punch that should be there isn't: the manager can add it
    <span className="inline-flex rounded-md bg-red-100 px-2 py-1 text-xs font-medium text-red-700">
      {log.missing === "clockIn"
        ? t("Missing clock-in")
        : t("Missing clock-out")}
    </span>
  ) : !log.clockOut || !log.clockIn ? (
    <span
      className="
        inline-flex
        rounded-md
        bg-orange-100
        px-2
        py-1
        text-xs
        font-medium
        text-orange-700
      "
    >
      {t("Not validated")}
    </span>
  ) : (() => {
      const minutes = getMinutesBetween(
        log.clockIn,
        log.clockOut
      );

      if (minutes !== null && minutes < 15) {
        return (
          <span
            className="
              inline-flex
              rounded-md
              bg-yellow-100
              px-2
              py-1
              text-xs
              font-medium
              text-yellow-700
            "
          >
            {t("Pause")}
          </span>
        );
      }

      return (
        <span
          className="
            inline-flex
            rounded-md
            bg-green-100
            px-2
            py-1
            text-xs
            font-medium
            text-green-700
          "
        >
          {t("Validated")}
        </span>
      );
    })()}
</td>

                    </tr>
                    </React.Fragment>
                  );
                })

              )}

            </tbody>

          </table>

        </div>

      </div>

      

      {/* ADD MODAL */}
      {showAddModal && (

        <div
          className="
            fixed
            inset-0
            z-50
            flex
            items-center
            justify-center
            bg-black/40
          "
        >

          <div
            className="
              w-[420px]
              rounded-xl
              bg-white
              p-6
              shadow-2xl
            "
          >

            <div className="mb-5 flex items-center justify-between">

              <h2 className="text-lg font-semibold text-gray-800">
                {t("Add a clock-in")}
              </h2>

              <button
                onClick={() => setShowAddModal(false)}
                disabled={savingAddPunch}
                className="text-xl text-gray-400 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ×
              </button>

            </div>

            <div className="space-y-4">

              {/* EMPLOYEE NUMBER */}
              {/* EMPLOYEE */}
<div>
  <label className="mb-1 block text-sm font-medium text-gray-600">
    {t("Employee")}
  </label>

  <select
    value={newPunch.deviceUserId}
    onChange={(e) =>
      setNewPunch((p) => ({
        ...p,
        deviceUserId: e.target.value,
      }))
    }
    disabled={loadingEmployees}
    className="
      w-full
      rounded-lg
      border
      border-gray-300
      bg-white
      px-3
      py-2
      text-sm
      text-gray-700
      outline-none
      focus:border-blue-500
      disabled:bg-gray-100
    "
  >
    <option value="">
      {loadingEmployees
        ? t("Loading employees…")
        : t("Select an employee")}
    </option>

    {employees.map((employee) => (
      <option
        key={employee._id ?? employee.num ?? employee.empNumber}
        value={normalizeDeviceId(String(employee.empNumber))}
      >
        {employee.empNumber} — {employee.LastName ?? employee.lastName ?? ""}{" "}
        {employee.FirstName ?? employee.firstName ?? ""}
      </option>
    ))}
  </select>
</div>

              {/* CLOCK IN OR CLOCK OUT: the manager says, nothing is guessed */}
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">
                  {t("Type")}
                </label>
                <div className="flex gap-2">
                  {(["in", "out"] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setNewPunch((p) => ({ ...p, punchType: type }))}
                      aria-pressed={newPunch.punchType === type}
                      className={`rounded-lg border px-3 py-2 text-sm ${
                        newPunch.punchType === type
                          ? type === "in"
                            ? "border-green-500 bg-green-50 text-green-700"
                            : "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-gray-300 bg-white text-gray-700"
                      }`}
                    >
                      {t(type === "in" ? "Clock in" : "Clock out")}
                    </button>
                  ))}
                </div>
              </div>

              {/* DATE/TIME */}
              <div>

                <label className="mb-1 block text-sm font-medium text-gray-600">
                  {t("Date and time")}
                </label>

                {/* timestamp is "YYYY-MM-DDTHH:mm": date from the calendar, time from the dropdowns */}
                <div className="flex flex-wrap items-center gap-2">
                  <DateInput
                    value={newPunch.timestamp.slice(0, 10)}
                    onChange={(d) =>
                      setNewPunch((p) => ({
                        ...p,
                        timestamp: `${d}T${p.timestamp.slice(11, 16) || "00:00"}`,
                      }))
                    }
                    className="w-32"
                  />
                  <TimeSelect
                    value={newPunch.timestamp.slice(11, 16)}
                    onChange={(tm) =>
                      setNewPunch((p) => ({
                        ...p,
                        // en-CA formats the local date as YYYY-MM-DD
                        timestamp: `${p.timestamp.slice(0, 10) || new Date().toLocaleDateString("en-CA")}T${tm}`,
                      }))
                    }
                  />
                </div>

              </div>

              {/* CONSOMMATION */}
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">
                  {t("Consumption")}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={newPunch.consomation}
                  onChange={(e) =>
                    setNewPunch((p) => ({
                      ...p,
                      consomation: Number(e.target.value),
                    }))
                  }
                  className="
                    w-full rounded-lg border border-gray-300
                    px-3 py-2 text-sm outline-none
                    focus:border-blue-500
                  "
                />
              </div>

              {/* PENALTY */}
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">
                  {t("Penalty")}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={newPunch.penalty}
                  onChange={(e) =>
                    setNewPunch((p) => ({
                      ...p,
                      penalty: Number(e.target.value),
                    }))
                  }
                  className="
                    w-full rounded-lg border border-gray-300
                    px-3 py-2 text-sm outline-none
                    focus:border-blue-500
                  "
                />
              </div>

              {/* BONUS */}
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">
                  {t("Bonus")}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={newPunch.bonus}
                  onChange={(e) =>
                    setNewPunch((p) => ({
                      ...p,
                      bonus: Number(e.target.value),
                    }))
                  }
                  className="
                    w-full rounded-lg border border-gray-300
                    px-3 py-2 text-sm outline-none
                    focus:border-blue-500
                  "
                />
              </div>

            </div>

            <div className="mt-6 flex justify-end gap-2">

              <button
                onClick={() => setShowAddModal(false)}
                disabled={savingAddPunch}
                className="
                  rounded-lg
                  border
                  border-gray-300
                  px-4
                  py-2
                  text-sm
                  text-gray-600
                  disabled:cursor-not-allowed
                  disabled:opacity-50
                "
              >
                {t("Cancel")}
              </button>

              <button
                onClick={addPunch}
                disabled={savingAddPunch}
                aria-busy={savingAddPunch}
                className={`
                  rounded-lg
                  px-5
                  py-2
                  text-sm
                  font-medium
                  text-white
                  transition-colors
                  ${savingAddPunch
                    ? "cursor-not-allowed bg-gray-400 opacity-70"
                    : "bg-[#c98573] hover:bg-[#b87565]"}
                `}
              >
                {savingAddPunch ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    {t("Saving…")}
                  </span>
                ) : (
                  "Add"
                )}
              </button>

            </div>

          </div>

        </div>

      )}

    </div>
  );
}
