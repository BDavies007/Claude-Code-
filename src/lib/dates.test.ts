import { describe, expect, it } from "vitest";
import {
  addMonths,
  daysBetween,
  isISODate,
  localToUtc,
  todayISO,
  utcToLocal,
  weekOf,
} from "./dates";

const LONDON = "Europe/London";

describe("dates", () => {
  it("uses the local calendar day, not the UTC one", () => {
    // 23:30 UTC in July is already tomorrow in London.
    expect(todayISO(new Date("2026-07-04T23:30:00Z"), LONDON)).toBe("2026-07-05");
    expect(todayISO(new Date("2026-12-04T23:30:00Z"), LONDON)).toBe("2026-12-04");
  });

  it("round-trips form times through UTC in summer and winter", () => {
    expect(localToUtc("2026-07-04T09:30", LONDON)).toBe("2026-07-04T08:30:00.000Z");
    expect(localToUtc("2026-12-04T09:30", LONDON)).toBe("2026-12-04T09:30:00.000Z");
    expect(utcToLocal("2026-07-04T08:30:00Z", LONDON)).toBe("2026-07-04T09:30");
  });

  it("resolves times on the day the clocks change", () => {
    expect(localToUtc("2027-03-28T00:30", LONDON)).toBe("2027-03-28T00:30:00.000Z");
    expect(localToUtc("2027-03-28T03:00", LONDON)).toBe("2027-03-28T02:00:00.000Z");
  });

  it("runs weeks Monday to Sunday", () => {
    expect(weekOf("2026-12-28")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect(weekOf("2027-01-03")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });

  it("clamps month ends and counts days", () => {
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2026-12-28", 24)).toBe("2028-12-28");
    expect(daysBetween("2026-12-28", "2027-01-03")).toBe(6);
  });

  it("rejects impossible dates", () => {
    expect(isISODate("2026-02-30")).toBe(false);
    expect(isISODate("yesterday")).toBe(false);
    expect(isISODate("2026-02-28")).toBe(true);
  });
});
