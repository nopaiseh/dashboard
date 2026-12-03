"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
import { formatMonthDay } from "@/lib/ui/format";
import { applyOverlayBackgroundInert } from "@/lib/ui/overlay-inert";
import {
  PasskeyError,
  setAgentArchivedWithPasskey,
} from "@/lib/ui/passkey-client";
import { AgentSealAvatar } from "./AgentSealAvatar";
import { FingerprintIcon } from "./FingerprintIcon";

const emptySubscribe = () => () => undefined;

export const AGENTS_PAGE_TITLE_ID = "agents-page-title";

export type ArchivedAgentSummary = {
  id: string;
  slug: string;
  name: string;
  area: string;
  archived_at: string | null;
  sort_order: number | null;
};

function getFocusable(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

function agentsKey(agents: ArchivedAgentSummary[]): string {
  return agents.map((a) => a.id).join(",");
}

function isConnectedFocusTarget(
  el: HTMLElement | null | undefined,
): el is HTMLElement {
  return (
    !!el &&
    el.isConnected &&
    el !== document.body &&
    el !== document.documentElement
  );
}

function focusFallback(focusFallbackId: string): void {
  const el = document.getElementById(focusFallbackId);
  if (el instanceof HTMLElement && el.isConnected) {
    el.focus();
  }
}

function restoreFocus(
  preferred: HTMLElement | null | undefined,
  triggerEl: HTMLElement | null | undefined,
  focusFallbackId: string,
): void {
  if (isConnectedFocusTarget(preferred)) {
    preferred.focus();
    return;
  }
  if (isConnectedFocusTarget(triggerEl)) {
    triggerEl.focus();
    return;
  }
  focusFallback(focusFallbackId);
}

/**
 * Header trigger + sheet for restoring archived agents (design option C).
 * Only renders the trigger when there is at least one archived agent.
 */
export function ArchivedAgentsSheet({
  agents,
  disablePortal = false,
  focusFallbackId = AGENTS_PAGE_TITLE_ID,
}: {
  agents: ArchivedAgentSummary[];
  /** 测试用：跳过 portal，便于 renderToStaticMarkup / happy-dom。 */
  disablePortal?: boolean;
  /** When the trigger unmounts after the last restore, focus this element. */
  focusFallbackId?: string;
}) {
  const router = useRouter();
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"list" | "confirm">("list");
  const [selected, setSelected] = useState<ArchivedAgentSummary | null>(null);
  const [removedIds, setRemovedIds] = useState(() => new Set<string>());
  const [agentsSignature, setAgentsSignature] = useState(() =>
    agentsKey(agents),
  );
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const pendingRef = useRef(pending);

  const nextSignature = agentsKey(agents);
  if (nextSignature !== agentsSignature) {
    setAgentsSignature(nextSignature);
    setRemovedIds(new Set());
    if (agents.length === 0) {
      setOpen(false);
      setStep("list");
      setSelected(null);
      setError(null);
    }
  }

  const rows = agents.filter((a) => !removedIds.has(a.id));
  const count = rows.length;

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  function closeSheet() {
    if (pendingRef.current) return;
    setOpen(false);
    setStep("list");
    setSelected(null);
    setError(null);
  }

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const triggerEl = triggerRef.current;
    queueMicrotask(() => closeRef.current?.focus());
    const overlayCandidate = dialogRef.current?.closest(".qj-overlay");
    const overlayEl =
      overlayCandidate instanceof HTMLElement ? overlayCandidate : null;
    const clearInert = applyOverlayBackgroundInert(true, overlayEl);

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !pendingRef.current) {
        e.preventDefault();
        setOpen(false);
        setStep("list");
        setSelected(null);
        setError(null);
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
      // After last restore the trigger may be unmounted; fall back to page title.
      queueMicrotask(() => {
        restoreFocus(prevFocusRef.current, triggerEl, focusFallbackId);
      });
    };
  }, [open, focusFallbackId]);

  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => closeRef.current?.focus());
  }, [open, step]);

  // Hide trigger + sheet once nothing is archived (and sheet is closed).
  if (count === 0 && !open) {
    return null;
  }

  function onOpen() {
    setError(null);
    setOkMsg(null);
    setStep("list");
    setSelected(null);
    setOpen(true);
  }

  function onRequestUnarchive(agent: ArchivedAgentSummary) {
    setError(null);
    setOkMsg(null);
    setSelected(agent);
    setStep("confirm");
  }

  function onConfirmUnarchive() {
    if (!selected) return;
    setError(null);
    setOkMsg(null);
    const target = selected;
    startTransition(async () => {
      try {
        await setAgentArchivedWithPasskey({
          agentId: target.id,
          archived: false,
        });
        setRemovedIds((prev) => {
          const next = new Set(prev);
          next.add(target.id);
          return next;
        });
        setSelected(null);
        setStep("list");
        setOkMsg(`已恢复专员「${target.name}」`);
        router.refresh();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setError("已取消通行密钥验证");
          return;
        }
        if (err instanceof PasskeyError) {
          setError(err.message || "取消归档失败");
          return;
        }
        setError("取消归档失败，请重试");
      }
    });
  }

  const dialog =
    open && (disablePortal || isClient) ? (
      <div
        className={"qj-overlay"}
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !pending) closeSheet();
        }}
      >
        <div
          ref={dialogRef}
          className={`${"qj-sheet"} ${"qj-sheetArchived"}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div className={"qj-handle"} aria-hidden="true" />
          {step === "list" ? (
            <>
              <div className={"qj-archivedSheetHead"}>
                <h2 id={titleId}>已归档专员</h2>
                <button
                  ref={closeRef}
                  type="button"
                  className={`${"qj-btn"} ${"qj-btnGhost"} ${"qj-btnCompact"}`}
                  onClick={closeSheet}
                  disabled={pending}
                >
                  <span className={"qj-btnRow"}>关闭</span>
                </button>
              </div>
              <p className={"qj-listHint"}>
                恢复后会出现在专员名册中；已吊销的令牌不会自动恢复，需重新签发。恢复后看板写权限也需重新添加。
              </p>
              {okMsg ? (
                <p className={"qj-copyStatus"} role="status" aria-live="polite">
                  {okMsg}
                </p>
              ) : null}
              {count === 0 ? (
                <p className={"qj-empty"}>暂无已归档专员</p>
              ) : (
                <ul className={"qj-archivedList"}>
                  {rows.map((agent) => (
                    <li
                      key={agent.id}
                      className={"qj-archivedRow"}
                      data-state="archived"
                    >
                      <AgentSealAvatar
                        name={agent.name}
                        sortOrder={agent.sort_order}
                      />
                      <div className={"qj-archivedRowText"}>
                        <p className={"qj-archivedName"}>{agent.name}</p>
                        <p className={"qj-archivedRole"}>
                          {agent.area || "未设领域"}
                        </p>
                        <p className={"qj-archivedSlug"}>{agent.slug}</p>
                        <p className={"qj-archivedWhen"}>
                          归档于{" "}
                          {formatMonthDay(agent.archived_at) || "—"}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={`${"qj-btn"} ${"qj-btnGhost"} ${"qj-btnCompact"} ${"qj-btnNowrap"}`}
                        aria-label={`取消归档${agent.name}`}
                        disabled={pending}
                        onClick={() => onRequestUnarchive(agent)}
                      >
                        <span className={"qj-btnRow"}>取消归档</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <h2 id={titleId}>确认取消归档</h2>
              <p className={"qj-what"}>
                {selected
                  ? `将恢复专员「${selected.name}」到名册。`
                  : "将恢复专员到名册。"}
              </p>
              <p className={"qj-need"}>
                <FingerprintIcon />
                将再次验证通行密钥（指纹或面容）
              </p>
              <div className={"qj-fpMark"} aria-hidden="true">
                <FingerprintIcon large />
              </div>
              {error ? (
                <p
                  className={`${"qj-banner"} ${"qj-bannerError"}`}
                  role="alert"
                >
                  {error}
                </p>
              ) : null}
              <div
                className={`${"qj-actions"} ${"qj-unarchiveConfirmActions"}`}
              >
                <button
                  type="button"
                  className={"qj-btn"}
                  onClick={onConfirmUnarchive}
                  disabled={pending}
                >
                  <span className={"qj-btnRow"}>
                    <FingerprintIcon />
                    {pending ? "验证中…" : "验证并恢复"}
                  </span>
                  <span className={"qj-btnHint"}>需通行密钥确认</span>
                </button>
                <button
                  ref={closeRef}
                  type="button"
                  className={`${"qj-btn"} ${"qj-btnGhost"}`}
                  onClick={() => {
                    if (pending) return;
                    setStep("list");
                    setSelected(null);
                    setError(null);
                  }}
                  disabled={pending}
                >
                  <span className={"qj-btnRow"}>取消</span>
                </button>
              </div>
            </>
          )}
          {step === "list" && error ? (
            <p className={`${"qj-banner"} ${"qj-bannerError"}`} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    ) : null;

  return (
    <>
      {count > 0 ? (
        <button
          ref={triggerRef}
          type="button"
          className={"qj-archivedTrigger"}
          onClick={onOpen}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          已归档 {count}
        </button>
      ) : null}
      {dialog && (disablePortal ? dialog : createPortal(dialog, document.body))}
    </>
  );
}
