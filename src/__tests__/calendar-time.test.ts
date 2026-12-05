import { describe, expect, it } from "vitest";
import {
  eventTouchesLocalDay,
  formatYmd,
  monthRangeContaining,
  weekRangeContaining,
} from "@/lib/calendar/time";

describe("calendar time helpers", () => {
  it("builds Monday-start week in Singapore", () => {
    // Wednesday 2026-12-09 SGT
    const now = new Date("2026-12-09T04:00:00.000Z");
    const week = weekRangeContaining(now);
    expect(week.days[0]).toBe("2026-12-07"); // Monday
    expect(week.days[6]).toBe("2026-12-13");
    expect(week.days).toHaveLength(7);
  });

  it("builds month range", () => {
    const now = new Date("2026-12-09T04:00:00.000Z");
    const month = monthRangeContaining(now);
    expect(month.year).toBe(2026);
    expect(month.month).toBe(12);
    expect(month.startIso < month.endIso).toBe(true);
  });

  it("detects day touch for timed and all-day", () => {
    expect(
      eventTouchesLocalDay(
        "2026-12-09T02:00:00.000Z",
        "2026-12-09T03:00:00.000Z",
        false,
        "2026-12-09",
      ),
    ).toBe(true);
    expect(
      eventTouchesLocalDay(
        "2026-12-09T16:00:00.000Z",
        null,
        false,
        "2026-12-10",
      ),
    ).toBe(true); // 00:00 SGT next day
    expect(formatYmd(new Date("2026-12-09T16:00:00.000Z"))).toBe("2026-12-10");
  });
});
