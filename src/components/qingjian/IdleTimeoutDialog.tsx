"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  IDLE_CONTINUE_LABEL,
  IDLE_GOT_IT_LABEL,
  IDLE_LOGOUT_NOW_LABEL,
  IDLE_TIMEOUT_BODY,
  IDLE_TIMEOUT_BODY_ABSOLUTE,
  IDLE_TIMEOUT_TITLE,
} from "@/lib/ui/labels";
import { applyOverlayBackgroundInert } from "@/lib/ui/overlay-inert";
import {
  formatCountdown,
  shouldAnnounceCountdown,
} from "@/lib/ui/session-client";

const emptySubscribe = () => () => undefined;

export function IdleTimeoutDialog({
  open,
  remainingMs,
  busy = false,
  pendingAction = null,
  /** 已达绝对上限：改用上限文案，主按钮为「知道了」仅关闭（不暗示可延长）。 */
  absoluteCap = false,
  /** 「立即登出」失败时的行内提示；成功或未尝试时为 null。 */
  error = null,
  onContinue,
  onLogoutNow,
  /** 测试用：跳过 portal，便于 renderToStaticMarkup。 */
  disablePortal = false,
}: {
  open: boolean;
  remainingMs: number;
  busy?: boolean;
  pendingAction?: "renew" | "logout" | null;
  absoluteCap?: boolean;
  error?: string | null;
  onContinue: () => void;
  onLogoutNow: () => void;
  disablePortal?: boolean;
}) {
  const titleId = useId();
  const descId = useId();
  const continueRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const announcedSecRef = useRef<number | null>(null);
  const wasBusyRef = useRef(false);
  const [liveText, setLiveText] = useState("");
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const countdown = formatCountdown(remainingMs);
  const body = absoluteCap ? IDLE_TIMEOUT_BODY_ABSOLUTE : IDLE_TIMEOUT_BODY;

  // 用 ref 读最新 busy / onContinue，避免倒计时重渲染时重绑键盘监听并抢回焦点
  const busyRef = useRef(busy);
  const onContinueRef = useRef(onContinue);
  useEffect(() => {
    busyRef.current = busy;
    onContinueRef.current = onContinue;
  }, [busy, onContinue]);

  useEffect(() => {
    if (!open) {
      announcedSecRef.current = null;
      queueMicrotask(() => setLiveText(""));
      return;
    }
    if (shouldAnnounceCountdown(remainingMs, announcedSecRef.current)) {
      const sec = Math.max(0, Math.ceil(remainingMs / 1000));
      announcedSecRef.current = sec;
      const text = `剩余 ${countdown}`;
      queueMicrotask(() => setLiveText(text));
    }
  }, [open, remainingMs, countdown]);

  // 仅在对话框打开时聚焦主按钮一次；倒计时 tick / busy 变化不再抢焦点
  useEffect(() => {
    if (!open) return;
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    queueMicrotask(() => continueRef.current?.focus());
    const overlayCandidate = dialogRef.current?.closest(".qj-overlay");
    const overlayEl =
      overlayCandidate instanceof HTMLElement ? overlayCandidate : null;
    const clearInert = applyOverlayBackgroundInert(true, overlayEl);

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!busyRef.current) onContinueRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      const list = Array.from(focusables).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      clearInert();
      previouslyFocused.current?.focus?.();
    };
  }, [open]);

  // busy 结束时若焦点已落到对话框外（禁用按钮导致），收回主按钮
  useEffect(() => {
    const wasBusy = wasBusyRef.current;
    wasBusyRef.current = busy;
    if (!open || !wasBusy || busy) return;
    const active = document.activeElement;
    const inside =
      active instanceof Node && dialogRef.current?.contains(active);
    if (!inside) {
      queueMicrotask(() => continueRef.current?.focus());
    }
  }, [busy, open]);

  const onOverlayDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // 点击遮罩等同继续使用（与 Esc 一致），避免误关却忘续期
      if (e.target === e.currentTarget && !busyRef.current) {
        onContinueRef.current();
      }
    },
    [],
  );

  if (!open) return null;
  if (!disablePortal && !isClient) return null;

  const dialog = (
    <div
      className="qj-overlay qj-idleOverlay"
      role="presentation"
      onMouseDown={onOverlayDown}
    >
      <div
        ref={dialogRef}
        className="qj-sheet qj-idleSheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="qj-handle" aria-hidden="true" />
        <h2 id={titleId}>{IDLE_TIMEOUT_TITLE}</h2>
        <p id={descId} className="qj-what">
          {body}
        </p>
        <p className="qj-idleCountdown" role="timer" aria-atomic="true">
          {countdown}
        </p>
        <p className="qj-visuallyHidden" aria-live="polite">
          {liveText}
        </p>
        {error ? (
          <p className="qj-banner qj-bannerError" role="alert">
            {error}
          </p>
        ) : null}
        <div className="qj-actions qj-idleActions">
          <button
            ref={continueRef}
            type="button"
            className="qj-btn"
            onClick={onContinue}
            disabled={busy}
          >
            <span className="qj-btnRow">
              {pendingAction === "renew" || (busy && pendingAction === null)
                ? "续期中…"
                : absoluteCap
                  ? IDLE_GOT_IT_LABEL
                  : IDLE_CONTINUE_LABEL}
            </span>
          </button>
          <button
            type="button"
            className="qj-btn qj-btnGhost qj-idleLogoutBtn"
            onClick={onLogoutNow}
            disabled={busy}
          >
            <span className="qj-btnRow">
              {pendingAction === "logout" ? "登出中…" : IDLE_LOGOUT_NOW_LABEL}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  if (disablePortal) return dialog;
  return createPortal(dialog, document.body);
}
