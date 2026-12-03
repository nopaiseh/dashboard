/**
 * 从真实 dashboard section blocks 解析订阅视图模型。
 * 按 payload.block_key 取块；字段对齐 subscription-validation.ts；
 * 不引用示例数字；缺字段 → 对应段为 null。
 */
import { expectedSubscriptionBlockType } from "@/lib/dashboard/subscription-validation";
import {
  SUB_CURRENCIES,
  SUB_CYCLES,
  SUB_FLAGS,
  SUB_PAY_METHODS,
  SUB_REVIEW_REASONS,
  SUB_SERVICE_CATEGORIES,
  SUB_UNITS,
  type SubCurrency,
  type SubCycle,
  type SubFlag,
  type SubPayMethod,
  type SubReviewReason,
  type SubServiceCategory,
} from "@/lib/dashboard/subscription-validation";
import {
  isSubscriptionBlockKey,
  SUBSCRIPTION_BLOCK_KEYS,
  type SubscriptionBlockKey,
} from "@/lib/subscription-block-keys";
import type {
  DashboardBlockPublic,
  DashboardSectionPublic,
} from "@/lib/dashboard/types";
import { isSensitivePayloadKey } from "./format";
import { asSubNumber, isSubUnit } from "./subscriptionFormat";
import type {
  SubAllItem,
  SubByCardItem,
  SubByCategoryPoint,
  SubConclusionData,
  SubMetricData,
  SubNext30Item,
  SubReviewItem,
  SubTodoItem,
  SubscriptionViewModel,
} from "./subscriptionModel";

const KEY_SET = new Set<string>(SUBSCRIPTION_BLOCK_KEYS);

function clean(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (isSensitivePayloadKey(k)) continue;
    out[k] = v;
  }
  return out;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function bool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

function payloadBlockKey(
  payload: Record<string, unknown>,
): SubscriptionBlockKey | undefined {
  const k = payload.block_key;
  if (typeof k !== "string") return undefined;
  return isSubscriptionBlockKey(k) ? k : undefined;
}

function findByKey(
  blocks: DashboardBlockPublic[],
  key: SubscriptionBlockKey,
): DashboardBlockPublic | undefined {
  return blocks.find((b) => {
    const p = clean(b.payload);
    return payloadBlockKey(p) === key && b.block_type === expectedSubscriptionBlockType(key);
  });
}

function isSubCurrency(v: unknown): v is SubCurrency {
  return typeof v === "string" && (SUB_CURRENCIES as readonly string[]).includes(v);
}

function isSubPay(v: unknown): v is SubPayMethod {
  return typeof v === "string" && (SUB_PAY_METHODS as readonly string[]).includes(v);
}

function isSubCycle(v: unknown): v is SubCycle {
  return typeof v === "string" && (SUB_CYCLES as readonly string[]).includes(v);
}

function isSubCategory(v: unknown): v is SubServiceCategory {
  return (
    typeof v === "string" &&
    (SUB_SERVICE_CATEGORIES as readonly string[]).includes(v)
  );
}

function isSubFlag(v: unknown): v is SubFlag {
  return typeof v === "string" && (SUB_FLAGS as readonly string[]).includes(v);
}

function isSubReviewReason(v: unknown): v is SubReviewReason {
  return (
    typeof v === "string" &&
    (SUB_REVIEW_REASONS as readonly string[]).includes(v)
  );
}

function parseJsonRows<T>(
  rawItems: unknown,
  mapOne: (obj: Record<string, unknown>) => T | null,
): T[] {
  if (!Array.isArray(rawItems)) return [];
  const out: T[] = [];
  for (const raw of rawItems) {
    if (typeof raw !== "string") continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        continue;
      }
      const row = mapOne(parsed as Record<string, unknown>);
      if (row) out.push(row);
    } catch {
      // skip bad item
    }
  }
  return out;
}

function parseConclusion(
  blocks: DashboardBlockPublic[],
): SubConclusionData | null {
  const b = findByKey(blocks, "sub_conclusion");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() ?? "";
  const text = str(p.text)?.trim() ?? "";
  if (!title && !text) return null;
  return { title, text };
}

function parseMetric(
  blocks: DashboardBlockPublic[],
  key: "sub_total_month" | "sub_total_year",
): SubMetricData | null {
  const b = findByKey(blocks, key);
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim();
  const value = asSubNumber(p.value);
  const label = str(p.label)?.trim() ?? "";
  const unitRaw = str(p.unit);
  const unit = unitRaw && isSubUnit(unitRaw) ? unitRaw : (SUB_UNITS[0] ?? "S$");
  const emptyText = str(p.empty_text)?.trim();
  if (value === null) {
    if (emptyText) {
      return {
        title: title ?? "",
        value: 0,
        label,
        unit,
        emptyText,
      };
    }
    return null;
  }
  if (!title) return null;
  const deltaMom = asSubNumber(p.delta_mom);
  return {
    title,
    value,
    label,
    unit,
    ...(deltaMom !== null ? { deltaMom } : {}),
    ...(emptyText ? { emptyText } : {}),
  };
}

function parseNext30(
  blocks: DashboardBlockPublic[],
): SubscriptionViewModel["next30"] {
  const b = findByKey(blocks, "sub_next30");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() ?? "";
  const emptyText = str(p.empty_text)?.trim();
  const items = parseJsonRows(p.items, (obj) => {
    const service = str(obj.service)?.trim();
    const amount = asSubNumber(obj.amount);
    const currency = obj.currency;
    const date = str(obj.date)?.trim();
    const remindOn = str(obj.remind_on)?.trim();
    const pay = obj.pay;
    if (
      !service ||
      amount === null ||
      !isSubCurrency(currency) ||
      !date ||
      !remindOn ||
      !isSubPay(pay)
    ) {
      return null;
    }
    const monthlySgd = asSubNumber(obj.monthly_sgd);
    return {
      service,
      amount,
      currency,
      date,
      remindOn,
      pay,
      ...(monthlySgd !== null ? { monthlySgd } : {}),
    } satisfies SubNext30Item;
  });
  // Default sort: date ascending (writer should already; enforce for display).
  items.sort((a, b) => a.date.localeCompare(b.date));
  return { title, items, ...(emptyText ? { emptyText } : {}) };
}

function parseAll(
  blocks: DashboardBlockPublic[],
): SubscriptionViewModel["all"] {
  const b = findByKey(blocks, "sub_all");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() ?? "";
  const emptyText = str(p.empty_text)?.trim();
  const items = parseJsonRows(p.items, (obj) => {
    const service = str(obj.service)?.trim();
    const category = obj.category;
    const amount = asSubNumber(obj.amount);
    const currency = obj.currency;
    const cycle = obj.cycle;
    const monthlySgd = asSubNumber(obj.monthly_sgd);
    const nextRenewal = str(obj.next_renewal)?.trim();
    const pay = obj.pay;
    const autoRenew = bool(obj.auto_renew);
    const flag = obj.flag;
    if (
      !service ||
      !isSubCategory(category) ||
      amount === null ||
      !isSubCurrency(currency) ||
      !isSubCycle(cycle) ||
      monthlySgd === null ||
      !nextRenewal ||
      !isSubPay(pay) ||
      autoRenew === undefined ||
      !isSubFlag(flag)
    ) {
      return null;
    }
    return {
      service,
      category,
      amount,
      currency,
      cycle,
      monthlySgd,
      nextRenewal,
      pay,
      autoRenew,
      flag,
    } satisfies SubAllItem;
  });
  // Default sort: monthly_sgd descending.
  items.sort((a, b) => b.monthlySgd - a.monthlySgd);
  return { title, items, ...(emptyText ? { emptyText } : {}) };
}

function parseByCategory(
  blocks: DashboardBlockPublic[],
): SubscriptionViewModel["byCategory"] {
  const b = findByKey(blocks, "sub_by_category");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() ?? "";
  const emptyText = str(p.empty_text)?.trim();
  const series = Array.isArray(p.series) ? p.series : [];
  const points: SubByCategoryPoint[] = [];
  for (const pt of series) {
    if (typeof pt !== "object" || pt === null || Array.isArray(pt)) continue;
    const row = pt as Record<string, unknown>;
    const category = row.t;
    const value = asSubNumber(row.v);
    if (!isSubCategory(category) || value === null) continue;
    points.push({ category, value });
  }
  return { title, points, ...(emptyText ? { emptyText } : {}) };
}

function parseByCard(
  blocks: DashboardBlockPublic[],
): SubscriptionViewModel["byCard"] {
  const b = findByKey(blocks, "sub_by_card");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() ?? "";
  const emptyText = str(p.empty_text)?.trim();
  const items = parseJsonRows(p.items, (obj) => {
    const pay = obj.pay;
    const monthlySgd = asSubNumber(obj.monthly_sgd);
    const count = asSubNumber(obj.count);
    if (!isSubPay(pay) || monthlySgd === null || count === null) return null;
    if (!Number.isInteger(count) || count < 0) return null;
    return { pay, monthlySgd, count } satisfies SubByCardItem;
  });
  return { title, items, ...(emptyText ? { emptyText } : {}) };
}

function parseReview(
  blocks: DashboardBlockPublic[],
): SubscriptionViewModel["review"] {
  const b = findByKey(blocks, "sub_review");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() ?? "";
  const emptyText = str(p.empty_text)?.trim();
  const items = parseJsonRows(p.items, (obj) => {
    const service = str(obj.service)?.trim();
    const reason = obj.reason;
    const note = str(obj.note) ?? "";
    if (!service || !isSubReviewReason(reason)) return null;
    return { service, reason, note } satisfies SubReviewItem;
  });
  return { title, items, ...(emptyText ? { emptyText } : {}) };
}

function parseTodos(
  blocks: DashboardBlockPublic[],
): SubscriptionViewModel["todos"] {
  const b = findByKey(blocks, "sub_todos");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() ?? "";
  const emptyText = str(p.empty_text)?.trim();
  const items = parseJsonRows(p.items, (obj) => {
    const title = str(obj.title)?.trim();
    const sub = str(obj.sub) ?? "";
    const due = str(obj.due)?.trim();
    if (!title || !due) return null;
    const item: SubTodoItem = { title, sub, due };
    if (bool(obj.overdue)) item.overdue = true;
    if (bool(obj.info)) item.info = true;
    if (bool(obj.irreversible)) item.irreversible = true;
    return item;
  });
  return { title, items, ...(emptyText ? { emptyText } : {}) };
}

function parseAssumptions(
  blocks: DashboardBlockPublic[],
): SubscriptionViewModel["assumptions"] {
  const b = findByKey(blocks, "sub_assumptions");
  if (!b) return null;
  const p = clean(b.payload);
  const title = str(p.title)?.trim() || "估算说明";
  const text = str(p.text)?.trim() ?? "";
  const emptyText = str(p.empty_text)?.trim();
  if (!text && emptyText) {
    return { title, text: "", emptyText };
  }
  if (!text) return null;
  return { title, text, ...(emptyText ? { emptyText } : {}) };
}

/** Keys the parser knows how to read (for coverage tests). */
export function subscriptionParserCoveredBlockKeys(): readonly string[] {
  return SUBSCRIPTION_BLOCK_KEYS;
}

export function parseSubscriptionModel(
  section: DashboardSectionPublic,
): SubscriptionViewModel {
  const blocks = section.blocks.filter((b) => {
    const key = payloadBlockKey(clean(b.payload));
    return key !== undefined && KEY_SET.has(key);
  });

  return {
    conclusion: parseConclusion(blocks),
    totalMonth: parseMetric(blocks, "sub_total_month"),
    totalYear: parseMetric(blocks, "sub_total_year"),
    next30: parseNext30(blocks),
    all: parseAll(blocks),
    byCategory: parseByCategory(blocks),
    byCard: parseByCard(blocks),
    review: parseReview(blocks),
    todos: parseTodos(blocks),
    assumptions: parseAssumptions(blocks),
  };
}
