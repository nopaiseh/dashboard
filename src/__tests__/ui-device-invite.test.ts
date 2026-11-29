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

import { AddDevicePanel } from "@/components/qingjian/AddDevicePanel";
import { LoginForm } from "@/components/qingjian/LoginForm";
import { TopNav } from "@/components/qingjian/TopNav";
import {
  PRIMARY_SITE_ORIGIN,
  buildDeviceInviteUrl,
  clearInviteFromLocation,
  copyTextToClipboard,
  getInviteLinkHint,
  loginPathWithoutInvite,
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

  it("exposes 15-minute single-use hint", () => {
    const hint = getInviteLinkHint();
    expect(hint).toContain("15");
    expect(hint).toMatch(/一次/);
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
  });

  it("shows register button when invite token is present", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, {
        siteName: "nopaiseh",
        inviteToken: FAKE_TOKEN,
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
        inviteToken: FAKE_TOKEN,
        initialRegisterError: REGISTER_INVITE_ERROR,
      }),
    );
    expect(html).toContain(REGISTER_INVITE_ERROR);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain(FAKE_TOKEN);
  });
});

describe("add-device panel UI", () => {
  it("TopNav exposes 添加新设备 control", () => {
    const html = renderToStaticMarkup(
      createElement(TopNav, {
        active: "today",
        counts: null,
        siteName: "nopaiseh",
      }),
    );
    expect(html).toContain("添加新设备");
    expect(html).toContain('aria-label="添加新设备"');
  });

  it("shows fake invite link with copy control and hint", () => {
    const html = renderToStaticMarkup(
      createElement(AddDevicePanel, {
        open: true,
        onClose: () => undefined,
        initialInviteUrl: FAKE_LINK,
      }),
    );
    expect(html).toContain(FAKE_LINK);
    expect(html).toContain("复制链接");
    expect(html).toContain('aria-label="复制登记链接"');
    expect(html).toContain("aria-live");
    expect(html).toContain("15");
    expect(html).toMatch(/一次/);
  });

  it("shows neutral error state", () => {
    const html = renderToStaticMarkup(
      createElement(AddDevicePanel, {
        open: true,
        onClose: () => undefined,
        initialError: "无法生成链接，请重试",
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
