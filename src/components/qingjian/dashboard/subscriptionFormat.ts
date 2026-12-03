/**
 * 订阅看板展示规则：
 * - 金额用原币种显示；非 SGD 时附折合 S$ 旁注（writer 预计算，前端不换汇）
 * - 缺数据 →「暂无数据」
 * - 0 → S$0.00 / ¥0.00 / $0.00
 * - 数字入参必须是 number；非 number 视为缺数据
 */

import {
  SUB_UNITS,
  type SubCurrency,
  type SubUnit,
} from "@/lib/dashboard/subscription-validation";

export { SUB_UNITS, type SubUnit };

export const SUB_EMPTY = "暂无数据";

/** 仅接受有限 number；其它一律视为缺数据。 */
export function asSubNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function isSubUnit(value: unknown): value is SubUnit {
  return (
    typeof value === "string" &&
    (SUB_UNITS as readonly string[]).includes(value)
  );
}

function currencyPrefix(currency: SubCurrency | string): string {
  if (currency === "SGD") return "S$";
  if (currency === "CNY") return "¥";
  if (currency === "USD") return "$";
  return String(currency);
}

/**
 * 原币种金额展示。缺 → 暂无数据；0 → 前缀0.00；负号用 Unicode −。
 */
export function formatSubMoney(
  value: unknown,
  currency: SubCurrency | string = "SGD",
  fractionDigits = 2,
): string {
  const n = asSubNumber(value);
  if (n === null) return SUB_EMPTY;
  const factor = 10 ** fractionDigits;
  const rounded = Math.round(n * factor) / factor;
  const prefix = currencyPrefix(currency);
  if (rounded === 0) {
    return `${prefix}${Number(0).toLocaleString("en-SG", {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    })}`;
  }
  const abs = Math.abs(rounded).toLocaleString("en-SG", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  const sign = rounded < 0 ? "−" : "";
  return `${sign}${prefix}${abs}`;
}

/** SGD 专用（合计卡 / 旁注）。 */
export function formatSubSgd(value: unknown, fractionDigits = 2): string {
  return formatSubMoney(value, "SGD", fractionDigits);
}

/**
 * 原币种 + 非 SGD 时折合 S$ 旁注。
 * 例：¥68.00（约 S$12.40）
 */
export function formatSubAmountWithSgdNote(
  amount: unknown,
  currency: SubCurrency | string,
  monthlySgd?: unknown,
): string {
  const primary = formatSubMoney(amount, currency);
  if (primary === SUB_EMPTY) return SUB_EMPTY;
  if (currency === "SGD") return primary;
  const sgd = asSubNumber(monthlySgd);
  if (sgd === null) return primary;
  return `${primary}（约 ${formatSubSgd(sgd)}）`;
}

export type SubCompareTone = "pos" | "neg" | "mut" | "empty";

export function subCompareTone(value: unknown): SubCompareTone {
  const n = asSubNumber(value);
  if (n === null) return "empty";
  if (n > 0) return "pos";
  if (n < 0) return "neg";
  return "mut";
}

export function subCompareArrow(value: unknown): string {
  const n = asSubNumber(value);
  if (n === null || n === 0) return "";
  return n > 0 ? "▲" : "▼";
}

/** 环比文案；缺 → 空串（调用方不渲染）。 */
export function formatSubDeltaMom(value: unknown): string | null {
  const n = asSubNumber(value);
  if (n === null) return null;
  if (n === 0) return "较上月持平";
  const abs = formatSubSgd(Math.abs(n));
  const arrow = subCompareArrow(n);
  return n > 0 ? `较上月 ${arrow}${abs}` : `较上月 ${arrow}${abs}`;
}

/** 百分比文案（类别分布）；缺 → — */
export function formatSubPct(value: unknown): string {
  const n = asSubNumber(value);
  if (n === null) return "—";
  return `${Math.round(n)}%`;
}

/** 将 0–100 映射到既有 qj-barFillN 档位（5% 步长）。 */
export function subBarFillClass(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return "qj-barFill0";
  const stepped = Math.min(100, Math.max(0, Math.round(pct / 5) * 5));
  return `qj-barFill${stepped}`;
}
