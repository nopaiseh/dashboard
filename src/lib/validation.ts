import { z } from "zod";
import { BANK_BLOCK_KEYS } from "@/lib/bank-block-keys";
import { CPF_BLOCK_KEYS } from "@/lib/cpf-block-keys";
import { normalizeDashboardCategory } from "@/lib/dashboard/category";

export const TITLE_MAX = 200;
export const BODY_MAX = 10_000;
export const PROJECT_MAX = 200;
export const OPTION_KEY_MAX = 64;
export const OPTION_LABEL_MAX = 200;
export const OPTIONS_MAX = 20;
export const REPLY_MAX = 5_000;
/** WebAuthn 凭据 ID：规范上限 1023 字节 → 无填充 base64url 最长 1364 字符 */
export const CREDENTIAL_ID_MAX = 1364;

/**
 * assertion / attestation 载荷：限制 id、rawId 长度，其余 WebAuthn 字段透传。
 * 超长在进库前由 zod 拒绝（400）；与其它 body 校验失败一样不计入登录失败锁定。
 */
export const webauthnCredentialPayloadSchema = z
  .object({
    id: z.string().max(CREDENTIAL_ID_MAX).optional(),
    rawId: z.string().max(CREDENTIAL_ID_MAX).optional(),
  })
  .passthrough();

const httpsUrl = z
  .string()
  .max(2048)
  .url()
  .refine((u) => u.startsWith("https://"), {
    message: "source_url must be https",
  });

export const itemOptionSchema = z
  .object({
    key: z.string().min(1).max(OPTION_KEY_MAX),
    label: z.string().min(1).max(OPTION_LABEL_MAX),
  })
  .strict();

export const itemOptionsSchema = z
  .array(itemOptionSchema)
  .max(OPTIONS_MAX)
  .superRefine((opts, ctx) => {
    const keys = opts.map((o) => o.key);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({
        code: "custom",
        message: "option keys must be unique",
      });
    }
  });

/** 仍支持的条目类型。 */
export const ITEM_KINDS = ["approval", "todo", "waiting"] as const;

/** 已移除；API 收到时返回明确 400。 */
export const REMOVED_ITEM_KINDS = [
  "question_to_user",
  "question_from_user",
] as const;

/**
 * kind 校验：对已移除类型给出清晰错误，其余仅允许 approval / todo / waiting。
 */
export const itemKindSchema = z.string().superRefine((val, ctx) => {
  if ((REMOVED_ITEM_KINDS as readonly string[]).includes(val)) {
    ctx.addIssue({
      code: "custom",
      message: `kind '${val}' has been removed; use approval, todo, or waiting`,
    });
    return;
  }
  if (!(ITEM_KINDS as readonly string[]).includes(val)) {
    ctx.addIssue({
      code: "custom",
      message: "kind must be approval, todo, or waiting",
    });
  }
}).transform((val) => val as (typeof ITEM_KINDS)[number]);

/** 从 zod 错误中取出 kind 相关的明确文案（已移除或非法）。 */
export function kindValidationErrorMessage(
  error: z.ZodError,
): string | undefined {
  const issue = error.issues.find(
    (i) => i.path.length === 1 && i.path[0] === "kind",
  );
  return issue?.message;
}

export const createItemSchema = z
  .object({
    kind: itemKindSchema,
    project: z.string().max(PROJECT_MAX).optional(),
    title: z.string().min(1).max(TITLE_MAX),
    body: z.string().max(BODY_MAX).optional(),
    options: itemOptionsSchema.optional(),
    due_at: z.string().datetime().nullable().optional(),
    source_url: httpsUrl.nullable().optional(),
  })
  .strict();

export const patchItemSchema = z
  .object({
    project: z.string().max(PROJECT_MAX).optional(),
    title: z.string().min(1).max(TITLE_MAX).optional(),
    body: z.string().max(BODY_MAX).optional(),
    options: itemOptionsSchema.optional(),
    due_at: z.string().datetime().nullable().optional(),
    source_url: httpsUrl.nullable().optional(),
    status: z.enum(["done", "withdrawn"]).optional(),
    kind: itemKindSchema.optional(),
  })
  .strict();

export const decisionSchema = z
  .object({
    action: z.enum(["approve", "reject", "reply"]),
    content_hash: z.string().regex(/^[a-f0-9]{64}$/),
    option_key: z.string().min(1).max(OPTION_KEY_MAX).optional(),
    reply_text: z.string().max(REPLY_MAX).optional(),
    assertion: webauthnCredentialPayloadSchema,
    challenge_id: z.string().uuid(),
  })
  .strict();

/** 新设备 invite：须带一次性登记令牌（无公开 bootstrap）。 */
export const registerOptionsSchema = z
  .object({
    token: z.string().min(1).max(512),
  })
  .strict();

export const registerVerifySchema = z
  .object({
    challenge_id: z.string().uuid(),
    attestation: webauthnCredentialPayloadSchema,
  })
  .strict();

export const authVerifySchema = z
  .object({
    challenge_id: z.string().uuid(),
    assertion: webauthnCredentialPayloadSchema,
  })
  .strict();

const dashboardCategoriesInputSchema = z
  .array(z.string().min(1).max(64))
  .max(64);

/** 决定 step-up，或所有者令牌操作 step-up（绑定动作 / agent / token）。 */
export const stepUpOptionsSchema = z.union([
  z
    .object({
      purpose: z.literal("step_up"),
      item_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("issue_agent_token"),
      agent_id: z.string().uuid(),
      categories: dashboardCategoriesInputSchema.optional().default([]),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("revoke_agent_token"),
      agent_id: z.string().uuid(),
      token_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("create_agent"),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("set_agent_dashboard_access"),
      agent_id: z.string().uuid(),
      categories: dashboardCategoriesInputSchema,
    })
    .strict(),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("update_agent_bot_id"),
      agent_id: z.string().uuid(),
      /** Target bot_id (null/empty → clear). Bound into step-up JWT. */
      bot_id: z.preprocess(
        (v) => (typeof v === "string" ? v.trim() : v),
        z.union([z.null(), z.literal(""), z.string().min(1).max(128)]),
      ),
    })
    .strict()
    .transform((v) => ({
      ...v,
      bot_id: v.bot_id === "" ? null : v.bot_id,
    })),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("archive_agent"),
      agent_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("unarchive_agent"),
      agent_id: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("step_up"),
      action: z.literal("register_invite"),
    })
    .strict(),
]);

/** Optional display name; empty string allowed; max 64. */
export const agentTokenNameSchema = z.string().max(64);

/** Optional kebab-case alias (2–32) or null to clear. Empty string → null. */
export const agentTokenAliasSchema = z.preprocess(
  (v) => (v === "" ? null : v),
  z.union([
    z.null(),
    z
      .string()
      .min(2, { message: "alias 长度须为 2–32 个字符" })
      .max(32, { message: "alias 长度须为 2–32 个字符" })
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
        message: "alias 须为小写字母、数字与连字符（如 my-token）",
      }),
  ]),
);

const agentSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: "slug must be lowercase kebab-case",
  });

export const createAgentSchema = z
  .object({
    slug: agentSlugSchema,
    name: z.preprocess(
      (v) => (typeof v === "string" ? v.trim() : v),
      z.string().min(1).max(100),
    ),
    area: z.preprocess(
      (v) => (typeof v === "string" ? v.trim() : v),
      z.string().max(100).default(""),
    ),
    bot_id: z.preprocess(
      (v) => {
        if (v === null || v === undefined) return v;
        if (typeof v !== "string") return v;
        const t = v.trim();
        return t === "" ? null : t;
      },
      z.union([z.null(), z.string().min(1).max(128)]).optional(),
    ),
    assertion: webauthnCredentialPayloadSchema,
    challenge_id: z.string().uuid(),
    binding: z.string().min(1).max(4096),
  })
  .strict();

const agentBotIdSchema = z.preprocess(
  (v) => {
    if (v === null || v === undefined) return v;
    if (typeof v !== "string") return v;
    const t = v.trim();
    return t === "" ? null : t;
  },
  z.union([z.null(), z.string().min(1).max(128)]),
);

const agentNameSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() : v),
  z
    .string()
    .min(1, { message: "name must not be empty" })
    .max(100),
);

/**
 * PATCH /api/owner/agents/:id
 * - name / area: session only (no passkey)
 * - bot_id / archived: require passkey assertion + binding
 * - slug is read-only after creation (rejected if present)
 */
export const patchAgentProfileSchema = z
  .object({
    name: agentNameSchema.optional(),
    area: z.preprocess(
      (v) => (typeof v === "string" ? v.trim() : v),
      z.string().max(100),
    ).optional(),
    bot_id: agentBotIdSchema.optional(),
    archived: z.boolean().optional(),
    assertion: webauthnCredentialPayloadSchema.optional(),
    challenge_id: z.string().uuid().optional(),
    binding: z.string().min(1).max(4096).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const hasMeta = v.name !== undefined || v.area !== undefined;
    const hasBot = v.bot_id !== undefined;
    const hasArchived = v.archived !== undefined;
    if (!hasMeta && !hasBot && !hasArchived) {
      ctx.addIssue({
        code: "custom",
        message: "at least one of name, area, bot_id, archived required",
      });
    }
    // One gated field per request so step-up binding action stays unambiguous.
    if (hasBot && hasArchived) {
      ctx.addIssue({
        code: "custom",
        message: "bot_id and archived must be updated in separate requests",
        path: ["archived"],
      });
    }
    if (hasBot || hasArchived) {
      if (!v.assertion || !v.challenge_id || !v.binding) {
        ctx.addIssue({
          code: "custom",
          message: "passkey required for bot_id or archive changes",
          path: ["assertion"],
        });
      }
    }
  });

export const issueAgentTokenSchema = z
  .object({
    assertion: webauthnCredentialPayloadSchema,
    challenge_id: z.string().uuid(),
    binding: z.string().min(1).max(4096),
    revoke_previous: z.boolean().optional().default(true),
    categories: dashboardCategoriesInputSchema.optional().default([]),
  })
  .strict();

export const revokeAgentTokenSchema = z
  .object({
    assertion: webauthnCredentialPayloadSchema,
    challenge_id: z.string().uuid(),
    binding: z.string().min(1).max(4096),
  })
  .strict();

/** PATCH name / alias — no passkey; at least one field required. */
export const patchAgentTokenSchema = z
  .object({
    name: agentTokenNameSchema.optional(),
    alias: agentTokenAliasSchema.optional(),
  })
  .strict()
  .refine((v) => v.name !== undefined || v.alias !== undefined, {
    message: "name or alias required",
  });

/**
 * Replace an agent's dashboard write access (writers + all active token
 * scopes) via set_agent_dashboard_access RPC. Passkey step-up required.
 */
export const setAgentDashboardAccessSchema = z
  .object({
    assertion: webauthnCredentialPayloadSchema,
    challenge_id: z.string().uuid(),
    binding: z.string().min(1).max(4096),
    categories: dashboardCategoriesInputSchema,
  })
  .strict();

export const inviteSchema = z
  .object({
    assertion: webauthnCredentialPayloadSchema,
    challenge_id: z.string().uuid(),
    binding: z.string().min(1).max(4096),
  })
  .strict();

export const inboxQuerySchema = z
  .object({
    since: z.string().datetime({ offset: true }).optional(),
    after_id: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const itemsQuerySchema = z
  .object({
    kind: itemKindSchema.optional(),
    agent: z.string().uuid().optional(),
    status: z
      .enum([
        "open",
        "approved",
        "rejected",
        "replied",
        "done",
        "withdrawn",
      ])
      .optional(),
  })
  .strict();

/** Dashboard section / block API limits. */
export const DASHBOARD_CATEGORY_MAX = 64;
export const DASHBOARD_HEADLINE_MAX = 500;
export const DASHBOARD_LIST_ITEMS_MAX = 50;
export const DASHBOARD_LIST_ITEM_MAX = 500;
export const DASHBOARD_CHART_POINTS_MAX = 366;
export const DASHBOARD_EMPTY_TEXT_MAX = 500;
export const DASHBOARD_TIERS_MAX = 20;
export const DASHBOARD_TIER_KEY_MAX = 64;
export const DASHBOARD_TIER_LABEL_MAX = 200;
export const DASHBOARD_CHART_EVENTS_MAX = 100;
export const DASHBOARD_EVENT_LABEL_MAX = 200;
export const DASHBOARD_MISSING_YEARS_MAX = 50;
export const DASHBOARD_CHART_TIME_MAX = 16;
/** Calendar year bounds for next_tier_year / all_from_year / missing_years. */
export const DASHBOARD_YEAR_MIN = 1900;
export const DASHBOARD_YEAR_MAX = 2200;
/** Money / quantity bounds (SGD) for value, amount, delta_mom, ytd, overshoot, v. */
export const DASHBOARD_AMOUNT_MIN = -10_000_000;
export const DASHBOARD_AMOUNT_MAX = 10_000_000;
/**
 * Progress field bounds: accepts ratio (0..1+) or percent (0..100).
 * Upper 100 covers percent; lower 0 rejects negatives.
 */
export const DASHBOARD_PROGRESS_MIN = 0;
export const DASHBOARD_PROGRESS_MAX = 100;

export const dashboardBlockTypeSchema = z.enum([
  "headline",
  "metric",
  "progress",
  "list",
  "text",
  "chart_series",
]);

const dashboardFiniteAmount = z
  .number()
  .finite()
  .min(DASHBOARD_AMOUNT_MIN)
  .max(DASHBOARD_AMOUNT_MAX);

const dashboardProgressRatio = z
  .number()
  .finite()
  .min(DASHBOARD_PROGRESS_MIN)
  .max(DASHBOARD_PROGRESS_MAX);

const dashboardEmptyTextSchema = z.string().max(DASHBOARD_EMPTY_TEXT_MAX);
const dashboardYearSchema = z
  .number()
  .int()
  .finite()
  .min(DASHBOARD_YEAR_MIN)
  .max(DASHBOARD_YEAR_MAX);

/**
 * Year or year-month time key (`2026` / `2026-01`) with year in range.
 */
const dashboardChartTimeSchema = z
  .string()
  .min(1)
  .max(DASHBOARD_CHART_TIME_MAX)
  .regex(/^\d{4}(-\d{2})?$/)
  .refine((t) => {
    const y = Number(t.slice(0, 4));
    return y >= DASHBOARD_YEAR_MIN && y <= DASHBOARD_YEAR_MAX;
  });

const dashboardMissingYearsSchema = z
  .array(dashboardYearSchema)
  .max(DASHBOARD_MISSING_YEARS_MAX);

const progressTierSchema = z
  .array(
    z
      .object({
        key: z.string().min(1).max(DASHBOARD_TIER_KEY_MAX),
        label: z.string().min(1).max(DASHBOARD_TIER_LABEL_MAX),
        amount: dashboardFiniteAmount,
      })
      .strict(),
  )
  .max(DASHBOARD_TIERS_MAX);

const chartSeriesPointSchema = z
  .object({
    t: dashboardChartTimeSchema,
    v: dashboardFiniteAmount,
    phase: z.enum(["actual", "projected"]).optional(),
    grain: z.enum(["month", "year"]).optional(),
  })
  .strict();

const chartEventSchema = z
  .object({
    t: dashboardChartTimeSchema,
    kind: z.enum(["employer_change", "lump_sum"]),
    label: z.string().max(DASHBOARD_EVENT_LABEL_MAX).optional(),
  })
  .strict();

/**
 * Optional encrypted-payload slot key.
 * Accepts CPF ∪ bank keys at the zod layer; category-scoped rejection happens
 * in `parseDashboardBlockPayload` / API routes (wrong partition → 400).
 */
export const DASHBOARD_BLOCK_KEYS = [
  ...CPF_BLOCK_KEYS,
  ...BANK_BLOCK_KEYS,
] as const;

const dashboardBlockKeySchema = z.enum(DASHBOARD_BLOCK_KEYS);

const headlinePayloadSchema = z
  .object({
    text: z.string().max(DASHBOARD_HEADLINE_MAX),
    block_key: dashboardBlockKeySchema.optional(),
  })
  .strict();

const textPayloadSchema = z
  .object({
    text: z.string().max(BODY_MAX),
    title: z.string().max(TITLE_MAX).optional(),
    empty_text: dashboardEmptyTextSchema.optional(),
    missing_years: dashboardMissingYearsSchema.optional(),
    block_key: dashboardBlockKeySchema.optional(),
  })
  .strict();

const metricPayloadSchema = z
  .object({
    title: z.string().min(1).max(TITLE_MAX),
    value: dashboardFiniteAmount,
    unit: z.string().max(64).optional(),
    label: z.string().max(TITLE_MAX).optional(),
    delta_mom: dashboardFiniteAmount.optional(),
    ytd: dashboardFiniteAmount.optional(),
    empty_text: dashboardEmptyTextSchema.optional(),
    block_key: dashboardBlockKeySchema.optional(),
  })
  .strict();

const progressPayloadSchema = z
  .object({
    title: z.string().min(1).max(TITLE_MAX),
    target: z.string().max(TITLE_MAX).optional(),
    metric: z.string().max(TITLE_MAX).optional(),
    progress: dashboardProgressRatio,
    due_at: z.string().datetime().nullable().optional(),
    status: z.string().max(64).optional(),
    value: dashboardFiniteAmount.optional(),
    unit: z.string().max(64).optional(),
    tiers: progressTierSchema.optional(),
    reached_tier: z.string().min(1).max(DASHBOARD_TIER_KEY_MAX).optional(),
    next_tier: z.string().min(1).max(DASHBOARD_TIER_KEY_MAX).optional(),
    next_tier_year: dashboardYearSchema.optional(),
    overshoot: dashboardFiniteAmount.optional(),
    block_key: dashboardBlockKeySchema.optional(),
  })
  .strict();

const listPayloadSchema = z
  .object({
    title: z.string().max(TITLE_MAX).optional(),
    items: z
      .array(z.string().max(DASHBOARD_LIST_ITEM_MAX))
      .max(DASHBOARD_LIST_ITEMS_MAX),
    empty_text: dashboardEmptyTextSchema.optional(),
    missing_years: dashboardMissingYearsSchema.optional(),
    block_key: dashboardBlockKeySchema.optional(),
  })
  .strict();

const chartSeriesPayloadSchema = z
  .object({
    title: z.string().max(TITLE_MAX).optional(),
    series: z
      .array(chartSeriesPointSchema)
      .max(DASHBOARD_CHART_POINTS_MAX),
    events: z.array(chartEventSchema).max(DASHBOARD_CHART_EVENTS_MAX).optional(),
    all_from_year: dashboardYearSchema.optional(),
    range_default: z.enum(["12m", "all"]).optional(),
    block_key: dashboardBlockKeySchema.optional(),
  })
  .strict();

/** Payload must match block_type; API still accepts plaintext, DB stores ciphertext. */
export function dashboardPayloadSchemaFor(
  blockType: z.infer<typeof dashboardBlockTypeSchema>,
) {
  switch (blockType) {
    case "headline":
      return headlinePayloadSchema;
    case "text":
      return textPayloadSchema;
    case "metric":
      return metricPayloadSchema;
    case "progress":
      return progressPayloadSchema;
    case "list":
      return listPayloadSchema;
    case "chart_series":
      return chartSeriesPayloadSchema;
    default: {
      const _exhaustive: never = blockType;
      return _exhaustive;
    }
  }
}

export const upsertDashboardBlockSchema = z
  .object({
    block_type: dashboardBlockTypeSchema,
    sort_order: z.number().int().min(0).max(1_000_000).optional(),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

export const createDashboardSectionSchema = z
  .object({
    category: z
      .string()
      .transform((s) => normalizeDashboardCategory(s))
      .pipe(z.string().min(1).max(DASHBOARD_CATEGORY_MAX)),
    sort_order: z.number().int().min(0).max(1_000_000).optional(),
  })
  .strict();

export const patchDashboardSectionSchema = z
  .object({
    category: z
      .string()
      .transform((s) => normalizeDashboardCategory(s))
      .pipe(z.string().min(1).max(DASHBOARD_CATEGORY_MAX))
      .optional(),
    sort_order: z.number().int().min(0).max(1_000_000).optional(),
  })
  .strict();

/**
 * Structural create body only. Payload shape is validated after the section
 * category is known (`parseDashboardBlockPayload`) so bank vs CPF schemas can differ.
 */
export const createDashboardBlockSchema = z
  .object({
    section_id: z.string().uuid(),
    block_type: dashboardBlockTypeSchema,
    sort_order: z.number().int().min(0).max(1_000_000).optional(),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

export const patchDashboardBlockSchema = z
  .object({
    block_type: dashboardBlockTypeSchema.optional(),
    sort_order: z.number().int().min(0).max(1_000_000).optional(),
    payload: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    // Changing type without a matching payload would leave type/content disagreeing.
    if (val.block_type !== undefined && val.payload === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "payload is required when changing block_type",
        path: ["payload"],
      });
    }
  });

const NOTES_MAX = BODY_MAX;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const CALENDAR_SPAN_MAX_DAYS = 366;
/** Matches DB CHECK calendar_events_category_format. */
export const CALENDAR_CATEGORY_RE = /^[a-z0-9_-]{1,64}$/;

/**
 * Normalize + validate category for calendar_events.
 * null / omitted / blank → null; otherwise must match ^[a-z0-9_-]{1,64}$.
 */
export const calendarCategorySchema = z.preprocess((raw) => {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim().toLowerCase();
  return trimmed === "" ? null : trimmed;
}, z.union([z.null(), z.string().regex(CALENDAR_CATEGORY_RE)]).optional());

function refineCalendarSpan(
  val: {
    starts_at: string;
    ends_at?: string | null;
  },
  ctx: z.RefinementCtx,
): void {
  const start = new Date(val.starts_at);
  if (Number.isNaN(start.getTime())) {
    ctx.addIssue({
      code: "custom",
      message: "starts_at must be a valid datetime",
      path: ["starts_at"],
    });
    return;
  }
  if (val.ends_at == null || val.ends_at === undefined) return;
  const end = new Date(val.ends_at);
  if (Number.isNaN(end.getTime())) {
    ctx.addIssue({
      code: "custom",
      message: "ends_at must be a valid datetime",
      path: ["ends_at"],
    });
    return;
  }
  if (end.getTime() < start.getTime()) {
    ctx.addIssue({
      code: "custom",
      message: "ends_at must be >= starts_at",
      path: ["ends_at"],
    });
  }
  if (end.getTime() - start.getTime() > CALENDAR_SPAN_MAX_DAYS * MS_PER_DAY) {
    ctx.addIssue({
      code: "custom",
      message: "event span must be <= 366 days",
      path: ["ends_at"],
    });
  }
}

export const createCalendarEventSchema = z
  .object({
    title: z.string().min(1).max(TITLE_MAX),
    notes: z.string().max(NOTES_MAX).optional(),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }).nullable().optional(),
    all_day: z.boolean().optional(),
    category: calendarCategorySchema,
  })
  .strict()
  .superRefine(refineCalendarSpan);

export const patchCalendarEventSchema = z
  .object({
    title: z.string().min(1).max(TITLE_MAX).optional(),
    notes: z.string().max(NOTES_MAX).nullable().optional(),
    starts_at: z.string().datetime({ offset: true }).optional(),
    ends_at: z.string().datetime({ offset: true }).nullable().optional(),
    all_day: z.boolean().optional(),
    category: calendarCategorySchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Object.keys(val).length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "at least one field required",
      });
    }
    if (val.starts_at != null && val.ends_at !== undefined) {
      refineCalendarSpan(
        { starts_at: val.starts_at, ends_at: val.ends_at },
        ctx,
      );
    }
  });
