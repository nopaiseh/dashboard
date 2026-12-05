/**
 * Week/month helpers in Asia/Singapore (owner home calendar).
 * Week starts Monday.
 */

export const CALENDAR_TZ = "Asia/Singapore";

function ymdParts(
  date: Date,
  timeZone = CALENDAR_TZ,
): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  return { y, m, d };
}

/** Local calendar Y-M-D in the given IANA zone. */
export function formatYmd(date: Date, timeZone = CALENDAR_TZ): string {
  const { y, m, d } = ymdParts(date, timeZone);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Instant at local midnight for Y-M-D in zone (via noon UTC probe + offset). */
export function zonedMidnightIso(
  y: number,
  m: number,
  d: number,
  timeZone = CALENDAR_TZ,
): string {
  // Probe noon UTC on that civil date, then subtract the zone offset at that instant.
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const local = ymdParts(probe, timeZone);
  // Difference between desired civil date and what probe shows locally.
  const desired = Date.UTC(y, m - 1, d);
  const shown = Date.UTC(local.y, local.m - 1, local.d);
  const dayDeltaMs = desired - shown;
  const localNoon = new Date(probe.getTime() + dayDeltaMs);
  // Offset: UTC components vs local wall at localNoon.
  const wall = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(localNoon);
  const get = (t: Intl.DateTimeFormatPartTypes) =>
    Number(wall.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  const offset = asUtc - localNoon.getTime();
  const midnight = Date.UTC(y, m - 1, d) - offset;
  return new Date(midnight).toISOString();
}

export function addDaysYmd(
  y: number,
  m: number,
  d: number,
  delta: number,
): { y: number; m: number; d: number } {
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return {
    y: dt.getUTCFullYear(),
    m: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
  };
}

/** Monday-start week containing `now` in the zone. */
export function weekRangeContaining(
  now: Date = new Date(),
  timeZone = CALENDAR_TZ,
): { startIso: string; endIso: string; days: string[] } {
  const { y, m, d } = ymdParts(now, timeZone);
  // weekday: 0=Sun … 6=Sat in that zone
  const noonIso = zonedMidnightIso(y, m, d, timeZone);
  const noon = new Date(
    new Date(noonIso).getTime() + 12 * 60 * 60 * 1000,
  );
  const wd = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
  }).format(noon);
  const map: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const offset = map[wd] ?? 0;
  const monday = addDaysYmd(y, m, d, -offset);
  const nextMonday = addDaysYmd(monday.y, monday.m, monday.d, 7);
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    const day = addDaysYmd(monday.y, monday.m, monday.d, i);
    days.push(
      `${day.y}-${String(day.m).padStart(2, "0")}-${String(day.d).padStart(2, "0")}`,
    );
  }
  return {
    startIso: zonedMidnightIso(monday.y, monday.m, monday.d, timeZone),
    endIso: zonedMidnightIso(
      nextMonday.y,
      nextMonday.m,
      nextMonday.d,
      timeZone,
    ),
    days,
  };
}

/** Inclusive calendar month containing `now`. endIso = first of next month. */
export function monthRangeContaining(
  now: Date = new Date(),
  timeZone = CALENDAR_TZ,
): { startIso: string; endIso: string; year: number; month: number } {
  const { y, m } = ymdParts(now, timeZone);
  const next =
    m === 12 ? { y: y + 1, m: 1, d: 1 } : { y, m: m + 1, d: 1 };
  return {
    startIso: zonedMidnightIso(y, m, 1, timeZone),
    endIso: zonedMidnightIso(next.y, next.m, 1, timeZone),
    year: y,
    month: m,
  };
}

export function eventTouchesLocalDay(
  startsAt: string,
  endsAt: string | null,
  allDay: boolean,
  dayYmd: string,
  timeZone = CALENDAR_TZ,
): boolean {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return false;
  const startYmd = formatYmd(start, timeZone);
  if (!endsAt) {
    return startYmd === dayYmd;
  }
  const end = new Date(endsAt);
  if (Number.isNaN(end.getTime())) return false;
  // Half-open [start, end) for timed; all-day treats end as exclusive next-day midnight when equal date.
  const endYmd = formatYmd(end, timeZone);
  if (allDay) {
    return startYmd <= dayYmd && dayYmd < endYmd;
  }
  // Timed: include any day the event overlaps in local wall time.
  if (startYmd === dayYmd) return true;
  if (endYmd === dayYmd) {
    // Ends exactly at midnight of dayYmd → belongs to previous day.
    const endParts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(end);
    const h = Number(endParts.find((p) => p.type === "hour")?.value);
    const mi = Number(endParts.find((p) => p.type === "minute")?.value);
    const s = Number(endParts.find((p) => p.type === "second")?.value);
    if (h === 0 && mi === 0 && s === 0) return false;
    return true;
  }
  return startYmd < dayYmd && dayYmd < endYmd;
}

export function formatEventTimeLabel(
  startsAt: string,
  endsAt: string | null,
  allDay: boolean,
  timeZone = CALENDAR_TZ,
): string {
  if (allDay) return "全天";
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return "";
  const hm = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(start);
  if (!endsAt) return hm;
  const end = new Date(endsAt);
  if (Number.isNaN(end.getTime())) return hm;
  const endHm = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(end);
  return `${hm}–${endHm}`;
}
