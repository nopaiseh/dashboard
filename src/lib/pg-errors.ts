/** 自定义 SQLSTATE：冲突（乐观锁 / 条件更新失败 / 令牌已吊销） */
export const PG_CONFLICT = "XJ409";
/** 自定义 SQLSTATE：禁止 */
export const PG_FORBIDDEN = "XJ403";
/** 自定义 SQLSTATE：未找到 */
export const PG_NOT_FOUND = "XJ404";
/** 自定义 SQLSTATE：专员已归档（区别于 XJ409 吊销） */
export const PG_ARCHIVED = "XJ410";
/** 自定义 SQLSTATE：坏请求（空 name / nothing to update） */
export const PG_BAD_REQUEST = "XJ400";
/** 自定义 SQLSTATE：字段校验（name/area 超长等） */
export const PG_VALIDATION = "XJ422";
/** Postgres CHECK constraint violation */
export const PG_CHECK_VIOLATION = "23514";

/** API / UI 文案：已归档专员（勿与「令牌已吊销」混用） */
export const AGENT_ARCHIVED_MESSAGE = "专员已归档";

export interface RpcLikeError {
  code?: string | null;
  message?: string | null;
}

/** Zod-compatible flatten shape used by PATCH 400 `invalid body` responses. */
export type ZodFlattenLike = {
  formErrors: string[];
  fieldErrors: Record<string, string[]>;
};

export function isPgConflict(error: RpcLikeError | null | undefined): boolean {
  return error?.code === PG_CONFLICT;
}

export function isPgForbidden(error: RpcLikeError | null | undefined): boolean {
  return error?.code === PG_FORBIDDEN;
}

export function isPgNotFound(error: RpcLikeError | null | undefined): boolean {
  return error?.code === PG_NOT_FOUND;
}

export function isPgArchived(error: RpcLikeError | null | undefined): boolean {
  return error?.code === PG_ARCHIVED;
}

export function isPgBadRequest(error: RpcLikeError | null | undefined): boolean {
  return error?.code === PG_BAD_REQUEST;
}

export function isPgValidation(error: RpcLikeError | null | undefined): boolean {
  return error?.code === PG_VALIDATION;
}

export function isPgCheckViolation(
  error: RpcLikeError | null | undefined,
): boolean {
  return error?.code === PG_CHECK_VIOLATION;
}

/** Map update_agent XJ422 messages into the same flatten shape as Zod 400s. */
export function xj422ToZodFlatten(
  message: string | null | undefined,
): ZodFlattenLike {
  const msg = (message ?? "value too long").trim() || "value too long";
  const field = /area/i.test(msg) ? "area" : "name";
  return {
    formErrors: [],
    fieldErrors: { [field]: [msg] },
  };
}
