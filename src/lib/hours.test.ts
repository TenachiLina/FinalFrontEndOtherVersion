import { describe, expect, it } from "vitest";
import { formatHours } from "./hours";

describe("formatHours", () => {
  it("shows decimal hours as hours and minutes", () => {
    expect(formatHours(23.5)).toBe("23h30");
    expect(formatHours(8)).toBe("8h00");
    expect(formatHours(0.3)).toBe("0h18");
    expect(formatHours(7.983333)).toBe("7h59");
  });

  it("rounds to the minute, carrying into the hour", () => {
    expect(formatHours(1.9999)).toBe("2h00");
  });

  it("shows nothing worked for a missing or unreadable value, and keeps a negative sign", () => {
    expect(formatHours(undefined)).toBe("0h00");
    expect(formatHours(Number.NaN)).toBe("0h00");
    expect(formatHours(-1.25)).toBe("-1h15");
    expect(formatHours(-0.0001)).toBe("0h00");
  });
});
