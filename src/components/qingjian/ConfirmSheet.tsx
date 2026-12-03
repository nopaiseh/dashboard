"use client";

import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { applyOverlayBackgroundInert } from "@/lib/ui/overlay-inert";
import { FingerprintIcon } from "./FingerprintIcon";

const emptySubscribe = () => () => undefined;

function getFocusable(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

export function ConfirmSheet({
  open,
  title,
  optionLabel,
  busy,
  error,
  onConfirm,
  onCancel,
  disablePortal = false,
}: {
  open: boolean;
  title: string;
  optionLabel: string | null;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  disablePortal?: boolean;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef(busy);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    busyRef.current = busy;
    onCancelRef.current = onCancel;
  }, [busy, onCancel]);
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeRef.current?.focus();
    // Overlay may be the portal root or nested (disablePortal); resolve after paint.
    const overlayCandidate = dialogRef.current?.closest(".qj-overlay");
    const overlayEl =
      overlayCandidate instanceof HTMLElement ? overlayCandidate : null;
    const clearInert = applyOverlayBackgroundInert(true, overlayEl);
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        onCancelRef.current();
        return;
      }
      if (e.key === "Tab") {
        const focusables = getFocusable(dialogRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      clearInert();
      prevFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  if (!disablePortal && !isClient) return null;

  const dialog = (
    <div
      className={"qj-overlay"}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className={"qj-sheet"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className={"qj-handle"} aria-hidden="true" />
        <h2 id={titleId}>确认批准</h2>
        <p className={"qj-what"}>{title}</p>
        {optionLabel ? (
          <p className={"qj-what"}>选项：{optionLabel}</p>
        ) : null}
        <p className={"qj-need"}>
          <FingerprintIcon />
          将再次验证通行密钥（指纹或面容）
        </p>
        <div className={"qj-fpMark"} aria-hidden="true">
          <FingerprintIcon large />
        </div>
        {error ? (
          <p className={`${"qj-banner"} ${"qj-bannerError"}`} role="alert">
            {error}
          </p>
        ) : null}
        <div className={"qj-actions"}>
          <button
            type="button"
            className={"qj-btn"}
            onClick={onConfirm}
            disabled={busy}
          >
            <span className={"qj-btnRow"}>
              <FingerprintIcon />
              {busy ? "验证中…" : "验证并批准"}
            </span>
            <span className={"qj-btnHint"}>需通行密钥确认</span>
          </button>
          <button
            ref={closeRef}
            type="button"
            className={`${"qj-btn"} ${"qj-btnGhost"}`}
            onClick={onCancel}
            disabled={busy}
          >
            <span className={"qj-btnRow"}>取消</span>
          </button>
        </div>
      </div>
    </div>
  );

  if (disablePortal) return dialog;
  return createPortal(dialog, document.body);
}
