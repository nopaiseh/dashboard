/**
 * 旅行看板展示规则（假数据 / 真实块共用）：
 * - 时间：按 IANA tz 本地显示（Intl），可附缩写
 * - 倒计时：由 start_date 推导，不入库
 * - 订票尾号：仅 ref_tail → 「••••XX」
 * - 金额负号：Unicode −
 * - 缺数据 →「暂无数据」
 */

export const TRAVEL_EMPTY = "暂无数据";

/** 仅接受有限 number；其它一律视为缺数据。 */
export function asTravelNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * 金额展示：缺 → 暂无数据；0 保留小数；负号用 Unicode −。
 * currency 原样前缀（如 S$ / MYR）。
 */
export function formatTravelMoney(
  value: unknown,
  currency: string,
  fractionDigits = 0,
): string {
  const n = asTravelNumber(value);
  if (n === null) return TRAVEL_EMPTY;
  const cur = currency.trim() || "";
  const factor = 10 ** fractionDigits;
  const rounded = Math.round(n * factor) / factor;
  const abs = Math.abs(rounded).toLocaleString("en-SG", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  const sign = rounded < 0 ? "−" : "";
  if (!cur) return `${sign}${abs}`;
  if (cur.endsWith("$") || cur === "$" || cur === "S$" || cur === "¥" || cur === "€" || cur === "£") {
    return `${sign}${cur}${abs}`;
  }
  return `${sign}${abs} ${cur}`;
}

/** 订票号尾号：仅展示 •••• + ref_tail（≤2）。 */
export function formatTravelRefTail(refTail: string | undefined): string | null {
  if (!refTail?.trim()) return null;
  const t = refTail.trim();
  if (t.length > 2) return null;
  return `••••${t}`;
}

/**
 * 倒计时天数：相对「今天」（日历日，按 timeZone）。
 * 出发当天 → 0；已过 → 负；无效日期 → null。
 */
export function travelCountdownDays(
  startDate: string,
  now: Date = new Date(),
  timeZone = "Asia/Singapore",
): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return null;
  const todayYmd = formatYmdInZone(now, timeZone);
  if (!todayYmd) return null;
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(todayMs)) return null;
  return Math.round((startMs - todayMs) / (24 * 60 * 60 * 1000));
}

export function formatTravelCountdown(days: number | null): string {
  if (days === null) return TRAVEL_EMPTY;
  if (days > 0) return `还有 ${days} 天出发`;
  if (days === 0) return "今天出发";
  return `已出发 ${Math.abs(days)} 天`;
}

/** YYYY-MM-DD →「2027年1月10日」 */
export function formatTravelDate(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  if (!y || !m || !d) return ymd;
  return `${y}年${m}月${d}日`;
}

/** YYYY-MM →「2027年1月」；负月不会出现，仍用 − 兜底。 */
export function formatTravelMonth(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  if (!y || !m) return ym;
  return `${y}年${m}月`;
}

/**
 * ISO + IANA → 本地日期时间 + 可选 tz 缩写。
 * 例：`1月10日 08:30 SGT`
 */
export function formatTravelDateTime(
  iso: string,
  timeZone: string,
  opts?: { withDate?: boolean; withTzAbbr?: boolean },
): string {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return TRAVEL_EMPTY;
  const withDate = opts?.withDate !== false;
  const withTzAbbr = opts?.withTzAbbr !== false;
  try {
    const parts = new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      month: withDate ? "numeric" : undefined,
      day: withDate ? "numeric" : undefined,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZoneName: withTzAbbr ? "short" : undefined,
    }).formatToParts(new Date(instant));
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? "";
    const month = get("month");
    const day = get("day");
    const hour = get("hour");
    const minute = get("minute");
    const tzName = get("timeZoneName");
    const time = `${hour}:${minute}`;
    const datePart = withDate && month && day ? `${month}月${day}日 ` : "";
    const tzPart = withTzAbbr && tzName ? ` ${normalizeTzAbbr(tzName)}` : "";
    return `${datePart}${time}${tzPart}`.trim();
  } catch {
    return TRAVEL_EMPTY;
  }
}

/** 仅时间（行程时间轴左侧）。 */
export function formatTravelTimeOnly(iso: string, timeZone: string): string {
  return formatTravelDateTime(iso, timeZone, {
    withDate: false,
    withTzAbbr: false,
  });
}

export function formatTravelTzAbbr(iso: string, timeZone: string): string {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
      hour: "2-digit",
    }).formatToParts(new Date(instant));
    const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
    return normalizeTzAbbr(name);
  } catch {
    return "";
  }
}

function normalizeTzAbbr(raw: string): string {
  // GMT+8 → +08；保留 SGT / MYT 等缩写
  if (/^GMT/i.test(raw)) {
    const m = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/i.exec(raw);
    if (!m) return "UTC";
    const sign = m[1] === "-" ? "−" : "+";
    const hh = m[2]!.padStart(2, "0");
    return `${sign}${hh}`;
  }
  return raw;
}

function formatYmdInZone(date: Date, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (!y || !m || !d) return null;
    return `${y}-${m}-${d}`;
  } catch {
    return null;
  }
}

export function travelBookingStatusChipClass(
  status: string,
): string {
  if (status === "已订") return "chip chipOk";
  if (status === "待订") return "chip chipWarn";
  if (status === "待定") return "chip chipNeutral";
  return "chip chipNeutral";
}

export function travelDocumentStatusChipClass(status: string): string {
  if (status === "已备") return "chip chipOk";
  if (status === "未备") return "chip chipWarn";
  return "chip chipNeutral";
}
