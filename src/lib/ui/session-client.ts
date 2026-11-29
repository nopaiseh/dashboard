"use client";

/** 闲置提醒提前量：距 expiresAt ≤ 2 分钟弹出。 */
export const IDLE_WARN_MS = 2 * 60_000;
/** 用户活动触发续期的节流间隔。 */
export const RENEW_THROTTLE_MS = 60_000;
/** BroadcastChannel 名；localStorage 兜底键同名。 */
export const SESSION_CHANNEL_NAME = "nopaiseh-session";
export const SESSION_STORAGE_KEY = "nopaiseh-session";

export type SessionInfo = { expiresAt: number };

/** 登出原因：manual 不显示闲置提示；idle 显示「因 30 分钟未操作…」。 */
export type LogoutReason = "manual" | "idle";

export type SessionBroadcast =
  | { type: "renewed"; expiresAt: number }
  | { type: "logout"; reason: LogoutReason };

export type IdlePlan = {
  showWarn: boolean;
  remainingMs: number;
  msUntilWarn: number;
  msUntilExpire: number;
};

/** 根据服务端 expiresAt 计算提醒/到期计划（前端计时仅体验，过期以服务端为准）。 */
export function computeIdlePlan(
  expiresAt: number,
  now: number,
  warnMs: number = IDLE_WARN_MS,
): IdlePlan {
  const remainingMs = Math.max(0, expiresAt - now);
  const msUntilExpire = remainingMs;
  const msUntilWarn = Math.max(0, expiresAt - warnMs - now);
  const showWarn = remainingMs > 0 && remainingMs <= warnMs;
  return { showWarn, remainingMs, msUntilWarn, msUntilExpire };
}

/**
 * 续期是否真正延长了 expiresAt。
 * 临近 7 天绝对上限时服务端可能返回相同（或更早）的截止时间。
 */
export function didExpiresAtExtend(
  previousExpiresAt: number,
  nextExpiresAt: number,
): boolean {
  return nextExpiresAt > previousExpiresAt;
}

/** mm:ss 倒计时文案。 */
export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * 决定何时更新 aria-live 播报：每 30 秒，或最后 10 秒每秒。
 * 避免倒计时每秒朗读。
 */
export function shouldAnnounceCountdown(
  remainingMs: number,
  lastAnnouncedSec: number | null,
): boolean {
  const sec = Math.max(0, Math.ceil(remainingMs / 1000));
  if (lastAnnouncedSec === null) return true;
  if (sec === lastAnnouncedSec) return false;
  if (sec <= 10) return true;
  if (sec % 30 === 0) return true;
  return false;
}

export function loginPathWithReason(reason?: LogoutReason): string {
  return reason === "idle" ? "/login?reason=idle" : "/login";
}

let redirecting = false;

/** 跳转登录页；同页多次调用只跳一次。 */
export function redirectToLogin(reason?: LogoutReason): void {
  if (typeof window === "undefined") return;
  if (redirecting) return;
  const target = loginPathWithReason(reason);
  if (window.location.pathname === "/login") return;
  redirecting = true;
  window.location.assign(target);
}

/** 测试用：重置单次跳转闸门。 */
export function resetRedirectGateForTest(): void {
  redirecting = false;
}

export function redirectIfUnauthorized(
  res: Response,
  reason: LogoutReason = "idle",
): boolean {
  if (res.status !== 401) return false;
  redirectToLogin(reason);
  return true;
}

/**
 * 是否为本站同源 `/api/` 路径（含相对路径）。
 * 跨域或非 /api/ 请求不按会话 401 拦截。
 */
export function isSameOriginApiPath(input: RequestInfo | URL): boolean {
  try {
    const base =
      typeof window !== "undefined" && window.location?.href
        ? window.location.href
        : "http://localhost/";
    const url =
      typeof input === "string" || input instanceof URL
        ? new URL(String(input), base)
        : new URL(input.url, base);
    if (typeof window !== "undefined" && window.location?.origin) {
      if (url.origin !== window.location.origin) return false;
    }
    return url.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

/**
 * 受保护请求封装：仅对同源 `/api/` 路径在 401 时跳 `/login?reason=idle`。
 * 其余请求原样放行。
 */
export async function sessionFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(input, {
    credentials: "same-origin",
    ...init,
  });
  if (isSameOriginApiPath(input)) {
    redirectIfUnauthorized(res);
  }
  return res;
}

function parseExpiresAt(body: unknown): number | null {
  if (!body || typeof body !== "object") return null;
  const expiresAt = (body as { expiresAt?: unknown }).expiresAt;
  if (typeof expiresAt === "number" && Number.isFinite(expiresAt)) {
    return expiresAt;
  }
  if (typeof expiresAt === "string" && expiresAt.trim()) {
    const n = Number(expiresAt);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** 接口尚未部署（#52 未合并）或拒绝时静默返回 null，不抛错、不弹窗。 */
function isUnavailable(status: number): boolean {
  return status === 403 || status === 404 || status === 405 || status === 501;
}

/**
 * GET /api/auth/session → { expiresAt }；不续期。
 * 403/404/不可用 → null（优雅降级）；401 → 跳登录。
 */
export async function getSession(): Promise<SessionInfo | null> {
  try {
    const res = await fetch("/api/auth/session", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (isUnavailable(res.status)) return null;
    if (redirectIfUnauthorized(res)) return null;
    if (!res.ok) return null;
    const expiresAt = parseExpiresAt(await res.json());
    return expiresAt == null ? null : { expiresAt };
  } catch {
    return null;
  }
}

/**
 * POST /api/auth/session → 续期并返回新 expiresAt。
 * 不可用时返回 null（不报错）。
 */
export async function renewSession(): Promise<SessionInfo | null> {
  try {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (isUnavailable(res.status)) return null;
    if (redirectIfUnauthorized(res)) return null;
    if (!res.ok) return null;
    const expiresAt = parseExpiresAt(await res.json());
    if (expiresAt == null) return null;
    broadcastSession({ type: "renewed", expiresAt });
    return { expiresAt };
  } catch {
    return null;
  }
}

/**
 * POST /api/auth/logout；仅成功时广播并跳转。
 * 失败时不广播、不跳转，返回 false 供 UI 提示。
 */
export async function logout(options?: {
  reason?: LogoutReason;
  skipRedirect?: boolean;
}): Promise<boolean> {
  const reason: LogoutReason = options?.reason ?? "manual";
  let ok = false;
  try {
    const res = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    ok = res.ok;
  } catch {
    ok = false;
  }
  if (!ok) return false;
  broadcastSession({ type: "logout", reason });
  if (!options?.skipRedirect) {
    redirectToLogin(reason);
  }
  return true;
}

type BroadcastHandler = (msg: SessionBroadcast) => void;

function parseLogoutReason(raw: unknown): LogoutReason {
  return raw === "idle" ? "idle" : "manual";
}

export function parseBroadcast(raw: unknown): SessionBroadcast | null {
  if (!raw || typeof raw !== "object") return null;
  const type = (raw as { type?: unknown }).type;
  if (type === "logout") {
    return {
      type: "logout",
      reason: parseLogoutReason((raw as { reason?: unknown }).reason),
    };
  }
  if (type === "renewed") {
    const expiresAt = (raw as { expiresAt?: unknown }).expiresAt;
    if (typeof expiresAt === "number" && Number.isFinite(expiresAt)) {
      return { type: "renewed", expiresAt };
    }
  }
  return null;
}

let channel: BroadcastChannel | null | undefined;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined") return null;
  if (channel !== undefined) return channel;
  try {
    if (typeof BroadcastChannel === "undefined") {
      channel = null;
      return null;
    }
    channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
    return channel;
  } catch {
    channel = null;
    return null;
  }
}

/** 向其他标签广播会话事件；BroadcastChannel 不可用时用 localStorage 兜底。 */
export function broadcastSession(msg: SessionBroadcast): void {
  if (typeof window === "undefined") return;
  const ch = getChannel();
  if (ch) {
    try {
      ch.postMessage(msg);
      return;
    } catch {
      /* fallback to localStorage below */
    }
  }
  try {
    const payload = JSON.stringify({ ...msg, _t: Date.now() });
    window.localStorage.setItem(SESSION_STORAGE_KEY, payload);
    // 同文档内 storage 事件不触发；立刻清掉避免残留
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    /* private mode / quota */
  }
}

/** 订阅跨标签会话事件（BroadcastChannel + storage 兜底）。 */
export function subscribeSessionBroadcast(
  handler: BroadcastHandler,
): () => void {
  if (typeof window === "undefined") return () => undefined;

  const onMessage = (ev: MessageEvent) => {
    const msg = parseBroadcast(ev.data);
    if (msg) handler(msg);
  };

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== SESSION_STORAGE_KEY || !ev.newValue) return;
    try {
      const msg = parseBroadcast(JSON.parse(ev.newValue) as unknown);
      if (msg) handler(msg);
    } catch {
      /* 非法 JSON / 损坏数据：忽略，不崩溃 */
    }
  };

  const ch = getChannel();
  ch?.addEventListener("message", onMessage);
  window.addEventListener("storage", onStorage);

  return () => {
    ch?.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
  };
}

/** 测试用：重置模块内 BroadcastChannel 缓存。 */
export function resetSessionChannelForTest(): void {
  if (channel) {
    try {
      channel.close();
    } catch {
      /* ignore */
    }
  }
  channel = undefined;
}
