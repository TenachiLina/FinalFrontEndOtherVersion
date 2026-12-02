/**
 * Worked time as hours and minutes: 23.5 → "23h30", 0.3 → "0h18", 8 → "8h00".
 * The server sends decimal hours; the pages never show them with a comma.
 */
export function formatHours(hours: number | null | undefined): string {
  const value = Number(hours);
  if (!Number.isFinite(value)) return "0h00";
  const minutes = Math.round(Math.abs(value) * 60);
  const sign = value < 0 && minutes > 0 ? "-" : "";
  return `${sign}${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}
