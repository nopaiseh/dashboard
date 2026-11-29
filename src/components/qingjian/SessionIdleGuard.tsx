"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LOGOUT_FAILED } from "@/lib/ui/labels";
import {
  computeIdlePlan,
  didExpiresAtExtend,
  getSession,
  logout,
  redirectToLogin,
  renewSession,
  subscribeSessionBroadcast,
  type SessionInfo,
} from "@/lib/ui/session-client";
import { IdleTimeoutDialog } from "./IdleTimeoutDialog";

/**
 * 挂在 AppShell：按 GET expiresAt 安排闲置提醒；
 * 用户活动节流续期；跨标签同步；页面隐藏/恢复时重新校准。
 * session 接口不可用时静默降级（不弹窗、不报错）。
 */
type SessionIdleGuardProps = {
  /** 测试用：注入初始会话，跳过首轮 GET。 */
  initialSession?: SessionInfo | null;
  /** 测试用：禁用活动监听。 */
  disableActivity?: boolean;
};

export function SessionIdleGuard({
  initialSession = null,
  disableActivity = false,
}: SessionIdleGuardProps) {
  const [expiresAt, setExpiresAt] = useState<number | null>(
    initialSession?.expiresAt ?? null,
  );
  const [now, setNow] = useState(() => Date.now());
  const [pendingAction, setPendingAction] = useState<
    "renew" | "logout" | null
  >(null);
  const busy = pendingAction !== null;
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const [available, setAvailable] = useState(initialSession != null);
  const [absoluteCap, setAbsoluteCap] = useState(false);
  /** 「立即登出」失败时的行内错误；到期强制登出不走此路径。 */
  const [logoutError, setLogoutError] = useState<string | null>(null);
  /** 绝对上限下已关闭提醒的 expiresAt，避免循环弹窗。 */
  const [dismissedCapExpiresAt, setDismissedCapExpiresAt] = useState<
    number | null
  >(null);
  const lastRenewAt = useRef(0);
  const expiresAtRef = useRef<number | null>(initialSession?.expiresAt ?? null);
  const warnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expireTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimers = useCallback(() => {
    if (warnTimer.current) clearTimeout(warnTimer.current);
    if (expireTimer.current) clearTimeout(expireTimer.current);
    if (tickTimer.current) clearInterval(tickTimer.current);
    warnTimer.current = null;
    expireTimer.current = null;
    tickTimer.current = null;
  }, []);

  const applyExpiresAt = useCallback((next: number | null) => {
    const prev = expiresAtRef.current;
    if (prev != null && next != null && didExpiresAtExtend(prev, next)) {
      setAbsoluteCap(false);
      setDismissedCapExpiresAt(null);
    }
    expiresAtRef.current = next;
    setExpiresAt(next);
    if (next != null) setAvailable(true);
  }, []);

  const calibrate = useCallback(async () => {
    const session = await getSession();
    if (session == null) {
      // 接口不可用或已跳转；勿报错
      return;
    }
    applyExpiresAt(session.expiresAt);
    setNow(Date.now());
  }, [applyExpiresAt]);

  useEffect(() => {
    if (initialSession != null) return;
    // 异步校准，避免 effect 内同步 setState
    queueMicrotask(() => {
      void calibrate();
    });
  }, [calibrate, initialSession]);

  useEffect(() => {
    return subscribeSessionBroadcast((msg) => {
      if (msg.type === "logout") {
        // 手动登出 → /login；闲置 → /login?reason=idle
        redirectToLogin(msg.reason);
        return;
      }
      if (msg.type === "renewed") {
        applyExpiresAt(msg.expiresAt);
        setNow(Date.now());
      }
    });
  }, [applyExpiresAt]);

  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === "visible") {
        // 休眠唤醒：重新 GET 校准，并立刻按当前时钟重算剩余时间
        void calibrate();
        setNow(Date.now());
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [calibrate]);

  /**
   * 仅闲置到期路径：logout API 失败时仍跳登录页，避免 UI 卡住在已过期会话。
   * 「立即登出」失败只设 logoutError 留在对话框；到期定时器仍调用本函数，
   * 不受失败提示阻挡。
   */
  const forceIdleLogout = useCallback(async () => {
    const ok = await logout({ reason: "idle" });
    if (!ok) redirectToLogin("idle");
  }, []);

  // 按 expiresAt 安排提醒与到期（定时器回调里更新 now，避免 effect 同步 setState）
  useEffect(() => {
    clearTimers();
    if (expiresAt == null || !available) return;

    const plan = computeIdlePlan(expiresAt, Date.now());

    if (plan.msUntilExpire <= 0) {
      void forceIdleLogout();
      return clearTimers;
    }

    if (plan.showWarn) {
      tickTimer.current = setInterval(() => setNow(Date.now()), 1000);
    } else if (plan.msUntilWarn > 0) {
      warnTimer.current = setTimeout(() => {
        setNow(Date.now());
        tickTimer.current = setInterval(() => setNow(Date.now()), 1000);
      }, plan.msUntilWarn);
    }

    expireTimer.current = setTimeout(() => {
      void forceIdleLogout();
    }, plan.msUntilExpire);

    return clearTimers;
  }, [expiresAt, available, clearTimers, forceIdleLogout]);

  const tryRenewFromActivity = useCallback(async () => {
    if (!available || absoluteCap) return;
    const t = Date.now();
    if (t - lastRenewAt.current < 60_000) return;
    lastRenewAt.current = t;
    const prev = expiresAtRef.current;
    const session = await renewSession();
    if (!session) return;
    if (prev != null && !didExpiresAtExtend(prev, session.expiresAt)) {
      setAbsoluteCap(true);
      applyExpiresAt(session.expiresAt);
      setNow(Date.now());
      return;
    }
    applyExpiresAt(session.expiresAt);
    setNow(Date.now());
  }, [available, absoluteCap, applyExpiresAt]);

  const plan = expiresAt != null ? computeIdlePlan(expiresAt, now) : null;
  const dismissedForCurrent =
    expiresAt != null && dismissedCapExpiresAt === expiresAt;
  const showWarn = Boolean(plan?.showWarn && available && !dismissedForCurrent);
  const showWarnRef = useRef(false);
  useEffect(() => {
    showWarnRef.current = showWarn;
  }, [showWarn]);

  useEffect(() => {
    if (disableActivity || !available || showWarn) return;
    function onActivity() {
      if (showWarnRef.current || busyRef.current) return;
      void tryRenewFromActivity();
    }
    // 节流在 tryRenew 内；对话框打开时不自动续期，避免点击「立即登出」冒泡触发续期竞态
    window.addEventListener("click", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity, { passive: true });
    return () => {
      window.removeEventListener("click", onActivity);
      window.removeEventListener("keydown", onActivity);
    };
  }, [disableActivity, available, showWarn, tryRenewFromActivity]);

  const onContinue = useCallback(async () => {
    if (busy) return;
    setLogoutError(null);
    // 已达绝对上限：关闭提醒，不再循环弹窗 / 续期
    if (absoluteCap) {
      const current = expiresAtRef.current;
      if (current != null) setDismissedCapExpiresAt(current);
      return;
    }
    setPendingAction("renew");
    try {
      const prev = expiresAtRef.current;
      const session = await renewSession();
      // renewSession：401 → 已跳登录；网络/不可用 → null（静默，对话框保持）
      if (!session) return;
      lastRenewAt.current = Date.now();
      if (prev != null && !didExpiresAtExtend(prev, session.expiresAt)) {
        setAbsoluteCap(true);
        applyExpiresAt(session.expiresAt);
        setNow(Date.now());
        // 先展示上限文案；用户再次点「知道了」才关闭，避免循环续期
        return;
      }
      applyExpiresAt(session.expiresAt);
      setNow(Date.now());
    } finally {
      setPendingAction(null);
    }
  }, [busy, absoluteCap, applyExpiresAt]);

  const onLogoutNow = useCallback(async () => {
    if (busy) return;
    setPendingAction("logout");
    setLogoutError(null);
    try {
      // 用户主动点「立即登出」：失败则留在对话框提示，勿带闲置文案跳登录
      const ok = await logout({ reason: "idle" });
      if (!ok) setLogoutError(LOGOUT_FAILED);
    } finally {
      setPendingAction(null);
    }
  }, [busy]);

  // 稳定回调传给对话框，避免倒计时重渲染时身份变化触发焦点 effect
  const handleContinue = useCallback(() => {
    void onContinue();
  }, [onContinue]);

  const handleLogoutNow = useCallback(() => {
    void onLogoutNow();
  }, [onLogoutNow]);

  return (
    <IdleTimeoutDialog
      open={showWarn}
      remainingMs={plan?.remainingMs ?? 0}
      busy={busy}
      pendingAction={pendingAction}
      absoluteCap={absoluteCap}
      error={logoutError}
      onContinue={handleContinue}
      onLogoutNow={handleLogoutNow}
    />
  );
}
