"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  ACCOUNT_MENU_LABEL,
  ADD_DEVICE_LABEL,
  LOGOUT_FAILED,
  LOGOUT_LABEL,
} from "@/lib/ui/labels";
import { logout } from "@/lib/ui/session-client";

/** 菜单项键盘导航：ArrowDown/Up 循环；Home/End。 */
export function nextMenuIndex(
  current: number,
  key: string,
  length: number,
): number {
  if (length <= 0) return 0;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key === "ArrowDown") return (current + 1) % length;
  if (key === "ArrowUp") return (current - 1 + length) % length;
  return current;
}

export function isMenuToggleKey(key: string): boolean {
  return key === "Enter" || key === " " || key === "Spacebar";
}

function UserGlyph() {
  return (
    <svg
      className="qj-accountGlyph"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="8.5" r="3.5" fill="currentColor" />
      <path
        d="M5 19.2c.8-3.2 3.5-5.2 7-5.2s6.2 2 7 5.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AccountMenu({
  /** 无头像时展示的首字母；缺省用用户图标。 */
  initial = null,
  /** 测试用：初始展开菜单。 */
  initiallyOpen = false,
  /** 测试用：跳过 portal，便于 renderToStaticMarkup。 */
  disablePortal = false,
  /** 测试用：替换 logout，避免真实跳转。返回 false 表示失败。 */
  onLogout = null,
  /** 测试用：直接展示登出失败文案。 */
  initialError = null,
  /** 打开「添加新设备」面板（由 TopNav 注入）。 */
  onAddDevice = null,
}: {
  initial?: string | null;
  initiallyOpen?: boolean;
  disablePortal?: boolean;
  onLogout?: (() => boolean | Promise<boolean>) | null;
  initialError?: string | null;
  onAddDevice?: (() => void) | null;
}) {
  const menuId = useId();
  const triggerId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(initiallyOpen);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  const close = useCallback(() => {
    setOpen(false);
    queueMicrotask(() => triggerRef.current?.focus());
  }, []);

  const openMenu = useCallback(() => {
    setOpen(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const first = itemRefs.current[0];
    queueMicrotask(() => first?.focus());
  }, [open]);

  function handleAddDevice() {
    // Focus trigger before unmounting menu items so AddDevicePanel's
    // prevFocus restore lands on the account button (not document.body).
    triggerRef.current?.focus();
    setOpen(false);
    onAddDevice?.();
  }

  async function handleLogout() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const ok = onLogout
        ? await onLogout()
        : await logout({ reason: "manual" });
      if (!ok) {
        setError(LOGOUT_FAILED);
        return;
      }
      setOpen(false);
    } finally {
      setPending(false);
    }
  }

  function onTriggerKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (isMenuToggleKey(e.key)) {
      e.preventDefault();
      if (open) close();
      else openMenu();
      return;
    }
    if (e.key === "ArrowDown" && !open) {
      e.preventDefault();
      openMenu();
    }
  }

  function onMenuKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[];
    if (items.length === 0) return;
    const current = items.findIndex((el) => el === document.activeElement);
    if (
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      e.key === "Home" ||
      e.key === "End"
    ) {
      e.preventDefault();
      const next = nextMenuIndex(Math.max(0, current), e.key, items.length);
      items[next]?.focus();
      return;
    }
    if (e.key === "Tab") {
      close();
    }
  }

  const letter =
    initial && initial.trim() ? initial.trim().slice(0, 1).toUpperCase() : null;

  const menuNode = open ? (
    <div className="qj-accountDropdown">
      <div
        id={menuId}
        className="qj-accountMenu"
        role="menu"
        aria-labelledby={triggerId}
        onKeyDown={onMenuKeyDown}
      >
        <button
          type="button"
          role="menuitem"
          className="qj-accountMenuItem"
          ref={(el) => {
            itemRefs.current[0] = el;
          }}
          onClick={handleAddDevice}
        >
          {ADD_DEVICE_LABEL}
        </button>
        <div className="qj-accountMenuSep" role="separator" />
        <button
          type="button"
          role="menuitem"
          className="qj-accountMenuItem qj-accountMenuLogout"
          ref={(el) => {
            itemRefs.current[1] = el;
          }}
          disabled={pending}
          onClick={() => void handleLogout()}
        >
          {pending ? "登出中…" : LOGOUT_LABEL}
        </button>
      </div>
      {/* Outside role=menu so SRs announce and menu semantics stay valid. */}
      <p
        className={
          error ? "qj-accountMenuError" : "qj-visuallyHidden"
        }
        role="status"
        aria-live="polite"
      >
        {error ?? ""}
      </p>
    </div>
  ) : (
    <p className="qj-visuallyHidden" role="status" aria-live="polite">
      {error ?? ""}
    </p>
  );

  void disablePortal;

  return (
    <div className="qj-accountWrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="qj-accountBtn"
        aria-label={ACCOUNT_MENU_LABEL}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (open) close();
          else openMenu();
        }}
        onKeyDown={onTriggerKeyDown}
      >
        {letter ? (
          <span className="qj-accountInitial" aria-hidden="true">
            {letter}
          </span>
        ) : (
          <UserGlyph />
        )}
      </button>
      {menuNode}
    </div>
  );
}
