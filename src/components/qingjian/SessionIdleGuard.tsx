"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  computeIdlePlan,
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
export function SessionIdleGuard({
  /** 测试用：注入初始会话，跳过首轮 GET。 */
  initialSession = null,
  /** 测试用：禁用活动监听。 */
  disableActivity = false,
}: {
  initialSession?: SessionInfo | null;
  disableActivity?: boolean;
} = {}) {
  const [expiresAt, setExpiresAt] = useState<number | null>(
    initialSession?.expiresAt ?? null,
  );
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState(initialSession != null);
  const lastRenewAt = useRef(0);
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
        redirectToLogin("idle");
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
        void calibrate();
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [calibrate]);

  // 按 expiresAt 安排提醒与到期（定时器回调里更新 now，避免 effect 同步 setState）
  useEffect(() => {
    clearTimers();
    if (expiresAt == null || !available) return;

    const plan = computeIdlePlan(expiresAt, Date.now());

    if (plan.msUntilExpire <= 0) {
      void logout({ reason: "idle" });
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
      void logout({ reason: "idle" });
    }, plan.msUntilExpire);

    return clearTimers;
  }, [expiresAt, available, clearTimers]);

  const tryRenewFromActivity = useCallback(async () => {
    if (!available) return;
    const t = Date.now();
    if (t - lastRenewAt.current < 60_000) return;
    lastRenewAt.current = t;
    const session = await renewSession();
    if (session) {
      applyExpiresAt(session.expiresAt);
      setNow(Date.now());
    }
  }, [available, applyExpiresAt]);

  useEffect(() => {
    if (disableActivity || !available) return;
    function onActivity() {
      void tryRenewFromActivity();
    }
    // 节流在 tryRenew 内；事件本身轻量
    window.addEventListener("click", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity, { passive: true });
    return () => {
      window.removeEventListener("click", onActivity);
      window.removeEventListener("keydown", onActivity);
    };
  }, [disableActivity, available, tryRenewFromActivity]);

  const plan = expiresAt != null ? computeIdlePlan(expiresAt, now) : null;
  const showWarn = Boolean(plan?.showWarn && available);

  const onContinue = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const session = await renewSession();
      if (session) {
        lastRenewAt.current = Date.now();
        applyExpiresAt(session.expiresAt);
        setNow(Date.now());
      }
    } finally {
      setBusy(false);
    }
  }, [busy, applyExpiresAt]);

  const onLogoutNow = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await logout({ reason: "idle" });
    } finally {
      setBusy(false);
    }
  }, [busy]);

  return (
    <IdleTimeoutDialog
      open={showWarn}
      remainingMs={plan?.remainingMs ?? 0}
      busy={busy}
      onContinue={() => void onContinue()}
      onLogoutNow={() => void onLogoutNow()}
    />
  );
}
