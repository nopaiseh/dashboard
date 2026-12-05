const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;

export type HeaderDateParts = {
  /** e.g. 11月26日 */
  date: string;
  /** e.g. 周四 */
  weekday: string;
  /** e.g. 新加坡 */
  location: string;
};

/** 顶栏日期各段；窄屏可只显示 date。 */
export function formatHeaderDateParts(
  date: Date = new Date(),
  timeZone = "Asia/Singapore",
): HeaderDateParts {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(date);

  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const weekdayRaw = parts.find((p) => p.type === "weekday")?.value ?? "";
  const weekdayChar =
    weekdayRaw.replace(/^周/, "") || WEEKDAYS[date.getDay()];
  return {
    date: `${month}月${day}日`,
    weekday: `周${weekdayChar}`,
    location: "新加坡",
  };
}

/** 顶栏日期：11月26日 周四 · 新加坡 */
export function formatHeaderDate(
  date: Date = new Date(),
  timeZone = "Asia/Singapore",
): string {
  const { date: d, weekday, location } = formatHeaderDateParts(date, timeZone);
  return `${d} ${weekday} · ${location}`;
}

export function formatShortDate(
  iso: string | null | undefined,
  now: Date = new Date(),
  timeZone = "Asia/Singapore",
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";

  const sameDay = (a: Date, b: Date) =>
    formatYmd(a, timeZone) === formatYmd(b, timeZone);

  if (sameDay(d, now)) {
    return `今天 ${formatHm(d, timeZone)}`;
  }

  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if (sameDay(d, yesterday)) {
    return `昨天 ${formatHm(d, timeZone)}`;
  }

  const days = Math.floor((now.getTime() - d.getTime()) / (24 * 60 * 60 * 1000));
  if (days > 1 && days < 7) {
    return `${days} 天前`;
  }

  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    month: "numeric",
    day: "numeric",
  }).formatToParts(d);
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${month}月${day}日`;
}

/**
 * Relative board/activity label: "N 分钟前" / "N 小时前", then today/yesterday/
 * N days ago / month-day (via formatShortDate).
 */
export function formatRelativeTime(
  iso: string | null | undefined,
  now: Date = new Date(),
  timeZone = "Asia/Singapore",
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";

  const diffMs = now.getTime() - d.getTime();
  if (diffMs < 0) {
    return formatShortDate(iso, now, timeZone);
  }
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24 && formatYmd(d, timeZone) === formatYmd(now, timeZone)) {
    return `${hours} 小时前`;
  }
  return formatShortDate(iso, now, timeZone);
}

/** Absolute local datetime for title / screen readers. */
export function formatAbsoluteDateTime(
  iso: string | null | undefined,
  timeZone = "Asia/Singapore",
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}年${get("month")}月${get("day")}日 ${get("hour")}:${get("minute")}`;
}

export function formatDueDate(
  iso: string | null | undefined,
  now: Date = new Date(),
  timeZone = "Asia/Singapore",
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (formatYmd(d, timeZone) === formatYmd(now, timeZone)) {
    return "今天";
  }
  return formatMonthDay(d, timeZone);
}

/** Always `M月D日` (no「今天」); used for archive timestamps. */
export function formatMonthDay(
  isoOrDate: string | Date | null | undefined,
  timeZone = "Asia/Singapore",
): string {
  if (isoOrDate == null) return "";
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    month: "numeric",
    day: "numeric",
  }).formatToParts(d);
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${month}月${day}日`;
}

function formatYmd(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function formatHm(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** 来源链接展示名：取 hostname 或路径末段；仅 https 可点。 */
export function sourceLinkLabel(url: string | null | undefined): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : u.hostname;
  } catch {
    return url;
  }
}

export function isHttpsUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export function progressPercent(progress: number | string | null | undefined): number {
  const n = typeof progress === "string" ? Number(progress) : Number(progress ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n <= 1) return Math.round(n * 100);
  return Math.min(100, Math.round(n));
}
