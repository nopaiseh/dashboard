/**
 * Strict zod schemas for subscription dashboard block payloads.
 * Money is a number in original currency; SGD equivalent is a separate
 * writer-computed field (`monthly_sgd`). Frontend never converts FX.
 * List items remain JSON strings (parsed here for structure checks).
 * FAKE fixtures only — never real amounts / cards / account names.
 */

import { z } from "zod";
import {
  isSubscriptionBlockKey,
  SUBSCRIPTION_BLOCK_KEYS,
  type SubscriptionBlockKey,
} from "@/lib/subscription-block-keys";
import {
  BODY_MAX,
  DASHBOARD_AMOUNT_MAX,
  DASHBOARD_AMOUNT_MIN,
  DASHBOARD_CHART_POINTS_MAX,
  DASHBOARD_EMPTY_TEXT_MAX,
  DASHBOARD_LIST_ITEM_MAX,
  DASHBOARD_LIST_ITEMS_MAX,
  DASHBOARD_YEAR_MAX,
  DASHBOARD_YEAR_MIN,
  TITLE_MAX,
} from "@/lib/validation";

export const SUBSCRIPTION_TODOS_MAX = 50;

/** Original currencies for subscription amounts. */
export const SUB_CURRENCIES = ["SGD", "CNY", "USD"] as const;
export type SubCurrency = (typeof SUB_CURRENCIES)[number];

/** Billing cycle enum. */
export const SUB_CYCLES = [
  "monthly",
  "yearly",
  "every_30_days",
  "every_360_days",
  "every_2_years",
] as const;
export type SubCycle = (typeof SUB_CYCLES)[number];

/**
 * Payment method only — never card numbers / last4 / accounts.
 * Labels (汇丰卡 / 其他卡 / 未明) live in the frontend theme.
 */
export const SUB_PAY_METHODS = ["card_hsbc", "card_other", "unknown"] as const;
export type SubPayMethod = (typeof SUB_PAY_METHODS)[number];

/** Service category enum for `sub_all` / chart axis. */
export const SUB_SERVICE_CATEGORIES = [
  "phone",
  "cloud",
  "media",
  "dev",
  "domain",
  "vpn",
  "sport",
  "other",
] as const;
export type SubServiceCategory = (typeof SUB_SERVICE_CATEGORIES)[number];

export const SUB_FLAGS = ["none", "duplicate", "unused", "review"] as const;
export type SubFlag = (typeof SUB_FLAGS)[number];

export const SUB_REVIEW_REASONS = [
  "duplicate",
  "unused",
  "big_spender",
  "price_rise",
] as const;
export type SubReviewReason = (typeof SUB_REVIEW_REASONS)[number];

/** Fixed whitelist for subscription metric `unit` (monthly/yearly totals). */
export const SUB_UNITS = ["S$"] as const;
export type SubUnit = (typeof SUB_UNITS)[number];

const subAmount = z
  .number()
  .finite()
  .min(DASHBOARD_AMOUNT_MIN)
  .max(DASHBOARD_AMOUNT_MAX);

const subUnit = z.enum(SUB_UNITS);
const subCurrency = z.enum(SUB_CURRENCIES);
const subCycle = z.enum(SUB_CYCLES);
const subPay = z.enum(SUB_PAY_METHODS);
const subServiceCategory = z.enum(SUB_SERVICE_CATEGORIES);
const subFlag = z.enum(SUB_FLAGS);
const subReviewReason = z.enum(SUB_REVIEW_REASONS);

/** YYYY-MM-DD with real calendar day (rejects e.g. 2026-02-30). */
const subDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((t) => {
    const y = Number(t.slice(0, 4));
    const m = Number(t.slice(5, 7));
    const d = Number(t.slice(8, 10));
    if (y < DASHBOARD_YEAR_MIN || y > DASHBOARD_YEAR_MAX) return false;
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(`${t}T00:00:00Z`);
    return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === t;
  });

const subBlockKeySchema = z.enum(SUBSCRIPTION_BLOCK_KEYS);

/** Service / product label — never an account login / email. */
const subServiceName = z.string().min(1).max(TITLE_MAX);

function parseJsonItem<T>(
  raw: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false } {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = schema.safeParse(parsed);
    if (!result.success) return { ok: false };
    return { ok: true, value: result.data };
  } catch {
    return { ok: false };
  }
}

function jsonStringItems<T>(
  itemSchema: z.ZodType<T>,
  maxItems: number,
  refineItems?: (items: T[], ctx: z.RefinementCtx) => void,
  maxItemChars: number = DASHBOARD_LIST_ITEM_MAX,
) {
  return z
    .array(z.string().max(maxItemChars))
    .max(maxItems)
    .superRefine((rawItems, ctx) => {
      const parsed: T[] = [];
      for (let i = 0; i < rawItems.length; i++) {
        const item = rawItems[i]!;
        const result = parseJsonItem(item, itemSchema);
        if (!result.ok) {
          ctx.addIssue({
            code: "custom",
            message: "invalid list item",
            path: [i],
          });
          return;
        }
        parsed.push(result.value);
      }
      refineItems?.(parsed, ctx);
    });
}

const subTextPayloadSchema = z
  .object({
    block_key: subBlockKeySchema,
    text: z.string().max(BODY_MAX),
    title: z.string().max(TITLE_MAX).optional(),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

const subMetricPayloadSchema = z
  .object({
    block_key: subBlockKeySchema,
    title: z.string().min(1).max(TITLE_MAX),
    value: subAmount,
    label: z.string().max(TITLE_MAX),
    unit: subUnit,
    delta_mom: subAmount.optional(),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

const subNext30ItemSchema = z
  .object({
    service: subServiceName,
    amount: subAmount,
    currency: subCurrency,
    date: subDate,
    remind_on: subDate,
    pay: subPay,
    /**
     * Optional writer-precomputed SGD equivalent of this renewal charge.
     * When present and currency ≠ SGD, UI shows it as a side note (no FX on client).
     */
    monthly_sgd: subAmount.optional(),
  })
  .strict();

const subAllItemSchema = z
  .object({
    service: subServiceName,
    category: subServiceCategory,
    amount: subAmount,
    currency: subCurrency,
    cycle: subCycle,
    monthly_sgd: subAmount,
    next_renewal: subDate,
    pay: subPay,
    auto_renew: z.boolean(),
    flag: subFlag,
  })
  .strict();

const subByCardItemSchema = z
  .object({
    pay: subPay,
    monthly_sgd: subAmount,
    count: z.number().int().finite().min(0).max(DASHBOARD_LIST_ITEMS_MAX),
  })
  .strict();

const subReviewItemSchema = z
  .object({
    service: subServiceName,
    reason: subReviewReason,
    note: z.string().max(DASHBOARD_LIST_ITEM_MAX),
  })
  .strict();

const subTodoItemSchema = z
  .object({
    title: z.string().min(1).max(TITLE_MAX),
    sub: z.string().max(DASHBOARD_LIST_ITEM_MAX),
    due: subDate,
    overdue: z.boolean().optional(),
    info: z.boolean().optional(),
    irreversible: z.boolean().optional(),
  })
  .strict();

/**
 * Chart convention: series of `{ t, v }` points.
 * For by-category, `t` is the service-category enum (category name key).
 */
const subChartPointSchema = z
  .object({
    t: subServiceCategory,
    v: subAmount,
    phase: z.enum(["actual", "projected"]).optional(),
    grain: z.enum(["month", "year"]).optional(),
  })
  .strict();

const subNext30ListSchema = z
  .object({
    block_key: subBlockKeySchema,
    title: z.string().max(TITLE_MAX).optional(),
    items: jsonStringItems(subNext30ItemSchema, DASHBOARD_LIST_ITEMS_MAX),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

const subAllListSchema = z
  .object({
    block_key: subBlockKeySchema,
    title: z.string().max(TITLE_MAX).optional(),
    items: jsonStringItems(subAllItemSchema, DASHBOARD_LIST_ITEMS_MAX),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

const subByCardListSchema = z
  .object({
    block_key: subBlockKeySchema,
    title: z.string().max(TITLE_MAX).optional(),
    items: jsonStringItems(subByCardItemSchema, DASHBOARD_LIST_ITEMS_MAX),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

const subReviewListSchema = z
  .object({
    block_key: subBlockKeySchema,
    title: z.string().max(TITLE_MAX).optional(),
    items: jsonStringItems(subReviewItemSchema, DASHBOARD_LIST_ITEMS_MAX),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

const subTodosListSchema = z
  .object({
    block_key: subBlockKeySchema,
    title: z.string().max(TITLE_MAX).optional(),
    items: jsonStringItems(subTodoItemSchema, SUBSCRIPTION_TODOS_MAX),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

const subByCategoryChartSchema = z
  .object({
    block_key: subBlockKeySchema,
    title: z.string().max(TITLE_MAX).optional(),
    series: z.array(subChartPointSchema).max(DASHBOARD_CHART_POINTS_MAX),
    empty_text: z.string().max(DASHBOARD_EMPTY_TEXT_MAX).optional(),
  })
  .strict();

/**
 * Expected block_type for a subscription block_key (used by upsert path).
 */
export function expectedSubscriptionBlockType(
  blockKey: SubscriptionBlockKey,
): "text" | "metric" | "list" | "chart_series" {
  if (blockKey === "sub_conclusion" || blockKey === "sub_assumptions") {
    return "text";
  }
  if (blockKey === "sub_total_month" || blockKey === "sub_total_year") {
    return "metric";
  }
  if (blockKey === "sub_by_category") {
    return "chart_series";
  }
  return "list";
}

export type SubscriptionPayloadParseResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error?: z.ZodError };

/**
 * Strict-parse a subscription payload for the given block_type + block_key.
 * `block_key` must already be a subscription key and should match payload.block_key.
 */
export function parseSubscriptionBlockPayload(
  blockType: string,
  payload: unknown,
  blockKey: string,
): SubscriptionPayloadParseResult {
  if (!isSubscriptionBlockKey(blockKey)) {
    return { ok: false };
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return { ok: false };
  }
  const record = payload as Record<string, unknown>;
  if (record.block_key !== blockKey) {
    return { ok: false };
  }
  if (expectedSubscriptionBlockType(blockKey) !== blockType) {
    return { ok: false };
  }

  let schema: z.ZodType;
  switch (blockKey) {
    case "sub_conclusion":
    case "sub_assumptions":
      schema = subTextPayloadSchema;
      break;
    case "sub_total_month":
    case "sub_total_year":
      schema = subMetricPayloadSchema;
      break;
    case "sub_next30":
      schema = subNext30ListSchema;
      break;
    case "sub_all":
      schema = subAllListSchema;
      break;
    case "sub_by_category":
      schema = subByCategoryChartSchema;
      break;
    case "sub_by_card":
      schema = subByCardListSchema;
      break;
    case "sub_review":
      schema = subReviewListSchema;
      break;
    case "sub_todos":
      schema = subTodosListSchema;
      break;
    default: {
      const _exhaustive: never = blockKey;
      return _exhaustive;
    }
  }

  const parsed = schema.safeParse(record);
  if (!parsed.success) {
    return { ok: false, error: parsed.error };
  }
  return { ok: true, data: parsed.data as Record<string, unknown> };
}
