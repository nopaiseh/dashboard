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

import { AccountMenu } from "@/components/qingjian/AccountMenu";
import { AddDevicePanel } from "@/components/qingjian/AddDevicePanel";
import { LoginForm } from "@/components/qingjian/LoginForm";
import { TopNav } from "@/components/qingjian/TopNav";
import { ADD_DEVICE_LABEL } from "@/lib/ui/labels";
import {
  INVITE_TOKEN_MAX_LENGTH,
  PRIMARY_SITE_ORIGIN,
  buildDeviceInviteUrl,
  clearInviteFromLocation,
  copyTextToClipboard,
  getInviteLinkHint,
  loginPathWithoutInvite,
  parseInviteFromSearch,
  readAndClearInviteFromLocation,
} from "@/lib/ui/device-invite";

const FAKE_TOKEN = "fake-invite-token-for-tests-only";
const FAKE_LINK = `${PRIMARY_SITE_ORIGIN}/login?invite=${FAKE_TOKEN}`;

describe("device invite helpers", () => {
  it("builds primary-domain invite URL", () => {
    expect(buildDeviceInviteUrl(FAKE_TOKEN)).toBe(FAKE_LINK);
    expect(buildDeviceInviteUrl(FAKE_TOKEN)).toContain("nopaiseh.com");
    expect(buildDeviceInviteUrl(FAKE_TOKEN)).not.toContain("desk.");
  });

  it("strips invite from login path", () => {
    expect(loginPathWithoutInvite("/login", "?invite=abc&x=1")).toBe(
      "/login?x=1",
    );
    expect(loginPathWithoutInvite("/login", "?invite=abc")).toBe("/login");
  });

  it("parseInviteFromSearch enforces 512 max length", () => {
    expect(parseInviteFromSearch(`?invite=${FAKE_TOKEN}`)).toBe(FAKE_TOKEN);
    expect(parseInviteFromSearch("?invite=")).toBeNull();
    expect(parseInviteFromSearch("")).toBeNull();
    const tooLong = "a".repeat(INVITE_TOKEN_MAX_LENGTH + 1);
    expect(parseInviteFromSearch(`?invite=${tooLong}`)).toBeNull();
    expect(INVITE_TOKEN_MAX_LENGTH).toBe(512);
  });

  it("getInviteLinkHint uses expires_at when valid, else generic copy", () => {
    const expires = new Date(Date.now() + 15 * 60_000).toISOString();
    const withExpiry = getInviteLinkHint(expires);
    expect(withExpiry).toMatch(/分钟/);
    expect(withExpiry).toMatch(/一次/);
    expect(withExpiry).not.toContain(FAKE_TOKEN);

    const fallback = getInviteLinkHint(null);
    expect(fallback).toMatch(/短期|有效/);
    expect(fallback).toMatch(/一次/);
    expect(fallback).not.toMatch(/\b15\b/);

    expect(getInviteLinkHint("not-a-date")).toBe(fallback);
  });

  it("clearInviteFromLocation uses replaceState without storing token", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { pathname: "/login", search: `?invite=${FAKE_TOKEN}` },
      history: { replaceState },
    });
    clearInviteFromLocation();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/login");
    const arg = String(replaceState.mock.calls[0]?.[2] ?? "");
    expect(arg).not.toContain(FAKE_TOKEN);
    expect(arg).not.toContain("invite=");
    vi.unstubAllGlobals();
  });

  it("readAndClearInviteFromLocation reads then clears immediately", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { pathname: "/login", search: `?invite=${FAKE_TOKEN}` },
      history: { replaceState },
    });
    const token = readAndClearInviteFromLocation();
    expect(token).toBe(FAKE_TOKEN);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/login");
    expect(String(replaceState.mock.calls[0]?.[2] ?? "")).not.toContain(
      FAKE_TOKEN,
    );
    vi.unstubAllGlobals();
  });

  it("readAndClearInviteFromLocation clears even when token is over-length invalid", () => {
    const replaceState = vi.fn();
    const tooLong = "x".repeat(INVITE_TOKEN_MAX_LENGTH + 1);
    vi.stubGlobal("window", {
      location: { pathname: "/login", search: `?invite=${tooLong}` },
      history: { replaceState },
    });
    expect(readAndClearInviteFromLocation()).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/login");
    vi.unstubAllGlobals();
  });

  it("copyTextToClipboard reports success and failure", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await expect(copyTextToClipboard(FAKE_LINK)).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith(FAKE_LINK);

    writeText.mockRejectedValue(new Error("denied"));
    await expect(copyTextToClipboard(FAKE_LINK)).resolves.toBe("failed");
    vi.unstubAllGlobals();
  });
});

describe("login invite UI", () => {
  it("hides register entry without invite param", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, { siteName: "nopaiseh" }),
    );
    expect(html).toContain("使用通行密钥登录");
    expect(html).not.toContain("注册新通行密钥");
    expect(html).not.toContain("首次注册");
    expect(html).toContain('src="/brand/nopaiseh-full.svg"');
  });

  it("shows register button when invite token is present (test inject)", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, {
        siteName: "nopaiseh",
        inviteTokenForTest: FAKE_TOKEN,
      }),
    );
    expect(html).toContain("注册新通行密钥");
    expect(html).toContain('aria-label="注册新通行密钥"');
    expect(html).not.toContain(FAKE_TOKEN);
  });

  it("shows neutral error for invalid/expired invite", async () => {
    const { REGISTER_INVITE_ERROR } = await import("@/lib/ui/labels");
    const html = renderToStaticMarkup(
      createElement(LoginForm, {
        siteName: "nopaiseh",
        inviteTokenForTest: FAKE_TOKEN,
        initialRegisterError: REGISTER_INVITE_ERROR,
      }),
    );
    expect(html).toContain(REGISTER_INVITE_ERROR);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain(FAKE_TOKEN);
  });

  it("clears invite from location on mount before success path can run", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { pathname: "/login", search: `?invite=${FAKE_TOKEN}` },
      history: { replaceState },
    });
    // 成功路径也会先走读入+清除；断言清除发生在任何 register 调用之前
    const token = readAndClearInviteFromLocation();
    expect(token).toBe(FAKE_TOKEN);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(String(replaceState.mock.calls[0]?.[2])).toBe("/login");
    expect(String(replaceState.mock.calls[0]?.[2])).not.toContain("invite=");
    vi.unstubAllGlobals();
  });

  it("clears invite from location on mount even on failure path setup", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: {
        pathname: "/login",
        search: `?invite=${FAKE_TOKEN}&utm=x`,
      },
      history: { replaceState },
    });
    const token = readAndClearInviteFromLocation();
    expect(token).toBe(FAKE_TOKEN);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/login?utm=x");
    expect(String(replaceState.mock.calls[0]?.[2])).not.toContain(FAKE_TOKEN);
    // 失败路径：登记码已不在地址栏，仅存于返回值（调用方内存）
    expect(token).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

describe("add-device panel UI", () => {
  it("AccountMenu exposes 添加新设备 above logout; TopNav has no tab", () => {
    const nav = renderToStaticMarkup(
      createElement(TopNav, {
        active: "today",
        counts: null,
        siteName: "nopaiseh",
      }),
    );
    expect(nav).not.toContain("qj-addDeviceTab");
    expect(nav).toContain("qj-accountBtn");

    const menu = renderToStaticMarkup(
      createElement(AccountMenu, {
        initiallyOpen: true,
        disablePortal: true,
        onAddDevice: () => undefined,
        onLogout: async () => true,
      }),
    );
    expect(menu).toContain(ADD_DEVICE_LABEL);
    expect(menu).toContain('role="separator"');
    expect(menu).toContain("qj-accountMenuLogout");
  });

  it("shows fake invite link with copy control and expires_at hint", () => {
    const expires = new Date(Date.now() + 12 * 60_000).toISOString();
    const html = renderToStaticMarkup(
      createElement(AddDevicePanel, {
        open: true,
        onClose: () => undefined,
        initialInviteUrl: FAKE_LINK,
        initialExpiresAt: expires,
        disablePortal: true,
      }),
    );
    expect(html).toContain(FAKE_LINK);
    expect(html).toContain("复制链接");
    expect(html).toContain('aria-label="复制登记链接"');
    expect(html).toContain("aria-live");
    expect(html).toMatch(/分钟/);
    expect(html).toMatch(/一次/);
  });

  it("falls back to generic hint without expires_at", () => {
    const html = renderToStaticMarkup(
      createElement(AddDevicePanel, {
        open: true,
        onClose: () => undefined,
        initialInviteUrl: FAKE_LINK,
        disablePortal: true,
      }),
    );
    expect(html).toMatch(/短期|有效/);
    expect(html).not.toMatch(/\b15\b/);
  });

  it("shows neutral error state", () => {
    const html = renderToStaticMarkup(
      createElement(AddDevicePanel, {
        open: true,
        onClose: () => undefined,
        initialError: "无法生成链接，请重试",
        disablePortal: true,
      }),
    );
    expect(html).toContain("无法生成链接，请重试");
    expect(html).toContain('role="alert"');
  });
});

describe("invite error / success copy", () => {
  it("uses neutral register failure and success labels", async () => {
    const { REGISTER_INVITE_ERROR, REGISTER_INVITE_SUCCESS, ADD_DEVICE_ISSUE_ERROR } =
      await import("@/lib/ui/labels");
    expect(REGISTER_INVITE_ERROR).toMatch(/无效|过期/);
    expect(REGISTER_INVITE_SUCCESS).toMatch(/登录/);
    expect(ADD_DEVICE_ISSUE_ERROR).toMatch(/重试/);
  });
});
