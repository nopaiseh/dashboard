import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
    "aria-label"?: string;
    role?: string;
    onClick?: () => void;
  }) => createElement("a", { href, ...rest }, children),
}));

import {
  AccountMenu,
  isMenuToggleKey,
  nextMenuIndex,
} from "@/components/qingjian/AccountMenu";
import { IdleTimeoutDialog } from "@/components/qingjian/IdleTimeoutDialog";
import { LoginForm } from "@/components/qingjian/LoginForm";
import { TopNav } from "@/components/qingjian/TopNav";
import {
  ACCOUNT_MENU_LABEL,
  ADD_DEVICE_LABEL,
  IDLE_CONTINUE_LABEL,
  IDLE_GOT_IT_LABEL,
  IDLE_LOGIN_HINT,
  IDLE_LOGOUT_NOW_LABEL,
  IDLE_TIMEOUT_BODY,
  IDLE_TIMEOUT_BODY_ABSOLUTE,
  IDLE_TIMEOUT_TITLE,
  LOGOUT_FAILED,
  LOGOUT_LABEL,
} from "@/lib/ui/labels";
import { computeIdlePlan, didExpiresAtExtend } from "@/lib/ui/session-client";

describe("AccountMenu keyboard helpers", () => {
  it("cycles with arrows and jumps with Home/End", () => {
    expect(nextMenuIndex(0, "ArrowDown", 3)).toBe(1);
    expect(nextMenuIndex(2, "ArrowDown", 3)).toBe(0);
    expect(nextMenuIndex(0, "ArrowUp", 3)).toBe(2);
    expect(nextMenuIndex(1, "Home", 3)).toBe(0);
    expect(nextMenuIndex(0, "End", 3)).toBe(2);
    expect(isMenuToggleKey("Enter")).toBe(true);
    expect(isMenuToggleKey(" ")).toBe(true);
    expect(isMenuToggleKey("Escape")).toBe(false);
  });

  it("renders trigger aria and open menu with add-device above logout", () => {
    const closed = renderToStaticMarkup(createElement(AccountMenu));
    expect(closed).toContain(`aria-label="${ACCOUNT_MENU_LABEL}"`);
    expect(closed).toContain('aria-haspopup="menu"');
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain('role="menu"');

    const open = renderToStaticMarkup(
      createElement(AccountMenu, {
        initiallyOpen: true,
        disablePortal: true,
        onLogout: async () => true,
        onAddDevice: () => undefined,
      }),
    );
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('role="menu"');
    expect(open).toContain('role="menuitem"');
    expect(open).toContain(ADD_DEVICE_LABEL);
    expect(open).toContain(LOGOUT_LABEL);
    expect(open).toContain("qj-accountMenuSep");
    expect(open).toContain('role="separator"');
    expect(open).toContain("qj-accountMenuLogout");
    expect(open.indexOf(ADD_DEVICE_LABEL)).toBeLessThan(
      open.indexOf(LOGOUT_LABEL),
    );
  });

  it("shows logout failure status outside role=menu", () => {
    const html = renderToStaticMarkup(
      createElement(AccountMenu, {
        initiallyOpen: true,
        disablePortal: true,
        initialError: LOGOUT_FAILED,
        onLogout: async () => false,
      }),
    );
    expect(html).toContain(LOGOUT_FAILED);
    expect(html).toMatch(
      /role="menu"[\s\S]*?<\/div><p[^>]*role="status"[^>]*aria-live="polite"/,
    );
  });

  it("shows initial letter when provided", () => {
    const html = renderToStaticMarkup(
      createElement(AccountMenu, { initial: "肯" }),
    );
    expect(html).toContain("qj-accountInitial");
    expect(html).toContain("肯");
  });
});

describe("IdleTimeoutDialog", () => {
  it("shows title, countdown timer, and actions", () => {
    const html = renderToStaticMarkup(
      createElement(IdleTimeoutDialog, {
        open: true,
        remainingMs: 95_000,
        onContinue: () => undefined,
        onLogoutNow: () => undefined,
        disablePortal: true,
      }),
    );
    expect(html).toContain(IDLE_TIMEOUT_TITLE);
    expect(html).toContain(IDLE_TIMEOUT_BODY);
    expect(html).toContain(IDLE_CONTINUE_LABEL);
    expect(html).toContain(IDLE_LOGOUT_NOW_LABEL);
    expect(html).toContain('role="timer"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("01:35");
    expect(html).toContain('role="dialog"');
    expect(html).toContain("aria-modal");
  });

  it("uses absolute-cap copy and 「知道了」; does not claim renew extends login", () => {
    const html = renderToStaticMarkup(
      createElement(IdleTimeoutDialog, {
        open: true,
        remainingMs: 80_000,
        absoluteCap: true,
        onContinue: () => undefined,
        onLogoutNow: () => undefined,
        disablePortal: true,
      }),
    );
    expect(html).toContain(IDLE_TIMEOUT_BODY_ABSOLUTE);
    expect(html).toContain(IDLE_GOT_IT_LABEL);
    expect(html).not.toContain(IDLE_CONTINUE_LABEL);
    expect(html).not.toContain("继续使用可延长登录");
    expect(html).toContain(IDLE_TIMEOUT_TITLE);
  });

  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      createElement(IdleTimeoutDialog, {
        open: false,
        remainingMs: 0,
        onContinue: () => undefined,
        onLogoutNow: () => undefined,
        disablePortal: true,
      }),
    );
    expect(html).toBe("");
  });
});

describe("IdleGuard timing plan (cross-tab reset / absolute cap)", () => {
  it("recomputes warn window when expiresAt is renewed", () => {
    const now = 5_000_000;
    const warning = computeIdlePlan(now + 60_000, now);
    expect(warning.showWarn).toBe(true);

    // 其他标签续期后：新 expiresAt 收起提醒
    const renewed = computeIdlePlan(now + 30 * 60_000, now);
    expect(renewed.showWarn).toBe(false);
    expect(renewed.msUntilWarn).toBeGreaterThan(0);
  });

  it("absolute-cap non-extension keeps same warn window (no false renew)", () => {
    const now = 5_000_000;
    const expiresAt = now + 90_000;
    expect(didExpiresAtExtend(expiresAt, expiresAt)).toBe(false);
    const stillWarn = computeIdlePlan(expiresAt, now);
    expect(stillWarn.showWarn).toBe(true);
    // 关闭提醒后：同一 expiresAt 不应再因「续期」假成功而循环；由 Guard 用 dismissedCapExpiresAt 控制
    expect(stillWarn.remainingMs).toBe(90_000);
  });
});

describe("TopNav account entry", () => {
  it("places account control in brand row (not clipped by tabs)", () => {
    const html = renderToStaticMarkup(
      createElement(TopNav, {
        active: "today",
        counts: null,
        siteName: "nopaiseh",
      }),
    );
    expect(html).toContain("qj-brandTrailing");
    expect(html).toContain("qj-accountBtn");
    expect(html).toContain(`aria-label="${ACCOUNT_MENU_LABEL}"`);
    expect(html).not.toContain("qj-addDeviceTab");
  });
});

describe("LoginForm idle hint", () => {
  it("shows gentle idle logout status when reason=idle", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, {
        siteName: "nopaiseh",
        idleReasonForTest: true,
      }),
    );
    expect(html).toContain(IDLE_LOGIN_HINT);
    expect(html).toContain('role="status"');
    expect(html).toContain("qj-loginIdleHint");
    expect(html).not.toContain('role="alert"');
  });

  it("hides idle hint by default (manual logout path)", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, {
        siteName: "nopaiseh",
        idleReasonForTest: false,
      }),
    );
    expect(html).not.toContain(IDLE_LOGIN_HINT);
  });
});
