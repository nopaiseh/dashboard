import { createElement, type ComponentProps } from "react";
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
  }) => createElement("a", { href, ...rest }, children),
}));

import { TopNav } from "@/components/qingjian/TopNav";
import { LoginForm } from "@/components/qingjian/LoginForm";

describe("nopaiseh brand wordmark a11y", () => {
  it("TopNav renders accessible name nopaiseh", () => {
    const html = renderToStaticMarkup(
      createElement(TopNav, {
        active: "today",
        counts: null,
        siteName: "nopaiseh",
      } as ComponentProps<typeof TopNav>),
    );
    expect(html).toContain('aria-label="nopaiseh"');
    expect(html).toContain("qj-wordmarkSimple");
    expect(html).toContain('href="/"');
    expect(html).toContain("qj-metaDate");
    expect(html).toContain("qj-metaRest");
    expect(html).toContain("新加坡");
  });

  it("LoginForm renders accessible name nopaiseh via static image wordmark", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, { siteName: "nopaiseh" }),
    );
    expect(html).toContain('aria-label="nopaiseh"');
    expect(html).toContain("qj-wordmarkFull");
    expect(html).toContain('src="/brand/nopaiseh-full.svg"');
    expect(html).toContain('/brand/nopaiseh-full-on-dark.svg');
    // 字标改为静态图，不再内联 ~60KB SVG path
    expect(html).not.toContain('viewBox="0 0 1397 362"');
  });
});
