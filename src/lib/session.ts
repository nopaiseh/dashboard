import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { getSessionSecret } from "@/lib/env";
import type { SessionPayload } from "@/lib/types";

export const SESSION_COOKIE_NAME = "xjg_session";
/** 闲置超时：自 lastActivity 起 30 分钟；cookie maxAge 与 JWT exp 同步此窗口。 */
export const SESSION_IDLE_MS = 30 * 60 * 1000;
/** 会话绝对上限：自首次签发（iat）起 7 天，滑动续期不延长。 */
export const SESSION_ABSOLUTE_MAX = 7 * 24 * 60 * 60 * 1000;
/** 会话 JWT claim；与 step-up 绑定等其它令牌区分。 */
export const SESSION_TYP = "session";

/**
 * 是否计为「用户活动」从而允许滑动续期。
 *
 * 计为活动：真实页面导航、用户发起的受保护 API 请求（带有效会话到达 proxy 续期点）。
 *
 * 不计为活动（不续期）：
 * - 预取：`next-router-prefetch` / `Next-Router-Prefetch`、`purpose: prefetch`、
 *   `sec-purpose: prefetch`、`x-middleware-prefetch`
 * - 根本不会走到续期逻辑的路径（proxy 更早放行）：`/_next/static`、`/_next/image`、
 *   公开静态资源 / manifest / icons、公开登录与 agent API、健康检查类路径
 * - `GET/POST /api/auth/session`：proxy 不自动续期；仅 POST 在路由内显式续期
 */
export function isSessionActivityRequest(headers: Headers): boolean {
  const purpose = headers.get("purpose");
  if (purpose !== null) {
    const p = purpose.toLowerCase();
    if (p.includes("prefetch") || p.includes("prerender")) {
      return false;
    }
  }
  const secPurpose = headers.get("sec-purpose");
  if (secPurpose !== null) {
    const sp = secPurpose.toLowerCase();
    if (sp.includes("prefetch") || sp.includes("prerender")) {
      return false;
    }
  }
  if (headers.has("next-router-prefetch")) {
    return false;
  }
  if (headers.has("x-middleware-prefetch")) {
    return false;
  }
  return true;
}

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getSessionSecret());
}

/**
 * Cookie maxAge / JWT 剩余寿命（秒）：`min(闲置窗口, 距绝对上限剩余)`。
 * 近 7 天上限时不得再签发满 30 分钟。
 */
export function sessionTtlSeconds(
  iatSeconds: number,
  now: Date = new Date(),
): number {
  const nowSec = Math.floor(now.getTime() / 1000);
  const idleSeconds = Math.floor(SESSION_IDLE_MS / 1000);
  const remainingAbsolute =
    iatSeconds + Math.floor(SESSION_ABSOLUTE_MAX / 1000) - nowSec;
  return Math.max(0, Math.min(idleSeconds, remainingAbsolute));
}

/**
 * 签发会话。`issuedAtSeconds` 为首次登录时间（unix 秒）；
 * 滑动续期传入原 iat，不得改写。
 *
 * 显式带 typ=session，且不设 aud / purpose，避免与 step-up 绑定串等混淆。
 * JWT `exp` = now + sessionTtlSeconds(iat)（闲置与绝对上限取较短）。
 */
export async function createSessionToken(
  now: Date = new Date(),
  issuedAtSeconds?: number,
  jti?: string,
): Promise<string> {
  const lastActivity = Math.floor(now.getTime() / 1000);
  const iat = issuedAtSeconds ?? lastActivity;
  const ttl = sessionTtlSeconds(iat, now);
  const sessionJti = jti ?? crypto.randomUUID();
  return new SignJWT({
    sub: "owner",
    typ: SESSION_TYP,
    lastActivity,
  } satisfies Omit<SessionPayload, "iat" | "jti"> & {
    typ: typeof SESSION_TYP;
  } & JWTPayload)
    .setProtectedHeader({ alg: "HS256" })
    .setJti(sessionJti)
    .setIssuedAt(iat)
    .setExpirationTime(lastActivity + ttl)
    .sign(secretKey());
}

export async function verifySessionToken(
  token: string,
  now: Date = new Date(),
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ["HS256"],
      currentDate: now,
    });
    if (payload.sub !== "owner") {
      return null;
    }
    // 必须 typ=session：拒收无 typ 的旧会话（合并后重新登录一次）。
    if ((payload as { typ?: unknown }).typ !== SESSION_TYP) {
      return null;
    }
    // 拒收带 aud / purpose 的令牌（step-up 绑定等）
    if (payload.aud !== undefined && payload.aud !== null) {
      return null;
    }
    if ((payload as { purpose?: unknown }).purpose !== undefined) {
      return null;
    }
    // 旧会话无 iat → 视为过期，必须重新登录
    if (typeof payload.iat !== "number") {
      return null;
    }
    const absoluteDeadline = payload.iat * 1000 + SESSION_ABSOLUTE_MAX;
    if (now.getTime() > absoluteDeadline) {
      return null;
    }

    const lastActivity =
      typeof payload.lastActivity === "number"
        ? payload.lastActivity
        : payload.iat;
    const idleDeadline = lastActivity * 1000 + SESSION_IDLE_MS;
    if (now.getTime() > idleDeadline) {
      return null;
    }
    return {
      sub: "owner",
      iat: payload.iat,
      lastActivity,
      jti: typeof payload.jti === "string" ? payload.jti : undefined,
    };
  } catch {
    return null;
  }
}

/** 滑动闲置：校验通过则签发新 token 刷新 lastActivity，保留原 iat 与 jti。 */
export async function touchSessionToken(
  token: string,
  now: Date = new Date(),
): Promise<string | null> {
  const session = await verifySessionToken(token, now);
  if (!session) {
    return null;
  }
  return createSessionToken(now, session.iat, session.jti);
}

/**
 * 会话失效时刻（ms epoch）：闲置截止与绝对上限取较早者。
 * 供 `/api/auth/session` 返回 `expiresAt`；不含任何会话内容或标识。
 */
export function sessionExpiresAtMs(session: SessionPayload): number {
  const idleDeadline = session.lastActivity * 1000 + SESSION_IDLE_MS;
  const absoluteDeadline = session.iat * 1000 + SESSION_ABSOLUTE_MAX;
  return Math.min(idleDeadline, absoluteDeadline);
}

export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "strict" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
