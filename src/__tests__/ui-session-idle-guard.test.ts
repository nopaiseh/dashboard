/**
 * @vitest-environment happy-dom
 */
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionIdleGuard } from "@/components/qingjian/SessionIdleGuard";
import {
  IDLE_CONTINUE_LABEL,
  IDLE_GOT_IT_LABEL,
  IDLE_LOGOUT_NOW_LABEL,
  IDLE_TIMEOUT_BODY,
  IDLE_TIMEOUT_BODY_ABSOLUTE,
  IDLE_TIMEOUT_TITLE,
  LOGOUT_FAILED,
} from "@/lib/ui/labels";
import {
  resetRedirectGateForTest,
  resetSessionChannelForTest,
} from "@/lib/ui/session-client";

const FIXED_NOW = 1_700_000_000_000;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function findButtonByText(text: string): HTMLButtonElement | null {
  const buttons = Array.from(document.querySelectorAll("button"));
  return (
    buttons.find((b) => b.textContent?.replace(/\s+/g, "") === text) ?? null
  );
}

describe("SessionIdleGuard integration", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;
  let assign: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // React 19：happy-dom 下需声明 act 环境，避免异步更新误报
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.setSystemTime(FIXED_NOW);
    resetRedirectGateForTest();
    resetSessionChannelForTest();

    assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        pathname: "/",
        href: "http://localhost/",
        origin: "http://localhost",
        assign,
      },
    });

    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetRedirectGateForTest();
    resetSessionChannelForTest();
    document.body.innerHTML = "";
  });

  async function flush() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("(a) near idle expiry: warn → 「继续使用」renews and closes", async () => {
    const expiresAt = FIXED_NOW + 90_000;
    const renewedExpiresAt = FIXED_NOW + 30 * 60_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/session") && method === "POST") {
          return jsonResponse({ expiresAt: renewedExpiresAt });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    expect(document.body.textContent).toContain(IDLE_TIMEOUT_BODY);
    expect(document.body.textContent).toContain(IDLE_CONTINUE_LABEL);
    expect(document.body.textContent).not.toContain(IDLE_GOT_IT_LABEL);

    const continueBtn = findButtonByText(IDLE_CONTINUE_LABEL);
    expect(continueBtn).not.toBeNull();

    await act(async () => {
      continueBtn!.click();
      await Promise.resolve();
    });
    await flush();

    const renewCalls = fetchMock.mock.calls.filter(
      ([input, init]) =>
        String(input).includes("/api/auth/session") &&
        String((init as RequestInit | undefined)?.method ?? "GET").toUpperCase() ===
          "POST",
    );
    expect(renewCalls).toHaveLength(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("(b) absolute 7-day cap: 「知道了」dismisses without renew loop", async () => {
    const expiresAt = FIXED_NOW + 90_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/session") && method === "POST") {
          // 续期未延长：触达绝对上限
          return jsonResponse({ expiresAt });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    const continueBtn = findButtonByText(IDLE_CONTINUE_LABEL);
    expect(continueBtn).not.toBeNull();

    await act(async () => {
      continueBtn!.click();
      await Promise.resolve();
    });
    await flush();

    expect(document.body.textContent).toContain(IDLE_TIMEOUT_BODY_ABSOLUTE);
    expect(document.body.textContent).toContain(IDLE_GOT_IT_LABEL);
    expect(findButtonByText(IDLE_CONTINUE_LABEL)).toBeNull();

    const gotItBtn = findButtonByText(IDLE_GOT_IT_LABEL);
    expect(gotItBtn).not.toBeNull();

    const postsBeforeDismiss = fetchMock.mock.calls.filter(
      ([input, init]) =>
        String(input).includes("/api/auth/session") &&
        String((init as RequestInit | undefined)?.method ?? "GET").toUpperCase() ===
          "POST",
    ).length;
    expect(postsBeforeDismiss).toBe(1);

    await act(async () => {
      gotItBtn!.click();
      await Promise.resolve();
    });
    await flush();

    expect(document.querySelector('[role="dialog"]')).toBeNull();

    // 推进倒计时 tick：不应再弹出，也不应再发续期
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await flush();

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const postsAfter = fetchMock.mock.calls.filter(
      ([input, init]) =>
        String(input).includes("/api/auth/session") &&
        String((init as RequestInit | undefined)?.method ?? "GET").toUpperCase() ===
          "POST",
    ).length;
    expect(postsAfter).toBe(1);
  });

  it("(b2) after dismissing absolute-cap 「知道了」, still logs out when session expires", async () => {
    const expiresAt = FIXED_NOW + 90_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/session") && method === "POST") {
          return jsonResponse({ expiresAt });
        }
        if (url.includes("/api/auth/logout") && method === "POST") {
          return jsonResponse({ ok: true });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    await act(async () => {
      findButtonByText(IDLE_CONTINUE_LABEL)!.click();
      await Promise.resolve();
    });
    await flush();

    await act(async () => {
      findButtonByText(IDLE_GOT_IT_LABEL)!.click();
      await Promise.resolve();
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    const logoutBeforeExpire = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes("/api/auth/logout"),
    );
    expect(logoutBeforeExpire).toHaveLength(0);

    // 关闭提醒后到期定时器仍应触发闲置登出
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    await flush();

    const logoutCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes("/api/auth/logout"),
    );
    expect(logoutCalls).toHaveLength(1);
    expect(assign).toHaveBeenCalledWith("/login?reason=idle");
  });

  it("(c) already expired session logs out and redirects to idle login", async () => {
    const expiresAt = FIXED_NOW - 1_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/logout") && method === "POST") {
          return jsonResponse({ ok: true });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    const logoutCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes("/api/auth/logout"),
    );
    expect(logoutCalls.length).toBeGreaterThanOrEqual(1);
    expect(assign).toHaveBeenCalledWith("/login?reason=idle");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("(d) session API 403 (legacy Safari): silent degrade, no dialog/error", async () => {
    const appErrors: unknown[][] = [];
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation((...args: unknown[]) => {
        // 忽略 React act 环境提示；只收集业务侧错误
        const first = String(args[0] ?? "");
        if (first.includes("not configured to support act")) return;
        appErrors.push(args);
      });

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/session") && method === "GET") {
          return new Response("forbidden", { status: 403 });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(createElement(SessionIdleGuard, { disableActivity: true }));
    });
    // 首轮校准走 queueMicrotask + fetch
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flush();

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.textContent).not.toContain(IDLE_TIMEOUT_TITLE);
    expect(document.body.textContent).not.toMatch(/错误|失败|Error/i);
    expect(assign).not.toHaveBeenCalled();
    expect(appErrors).toEqual([]);
    expect(fetchMock).toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it("(e) renew 401: treat as expired — redirect to idle login (renewSession semantics)", async () => {
    // renewSession：401 → redirectIfUnauthorized → /login?reason=idle，返回 null；
    // Guard 不另弹错，busy 解除；跳转由 session-client 完成。
    const expiresAt = FIXED_NOW + 90_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/session") && method === "POST") {
          return new Response("unauthorized", { status: 401 });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    await act(async () => {
      findButtonByText(IDLE_CONTINUE_LABEL)!.click();
      await Promise.resolve();
    });
    await flush();

    expect(assign).toHaveBeenCalledWith("/login?reason=idle");
    // busy 已解除（按钮不再显示「续期中…」）
    expect(document.body.textContent).not.toContain("续期中…");
  });

  it("(f) renew network error: silent fallback — dialog stays, no redirect", async () => {
    // renewSession catch → null；Guard 保持对话框打开，不跳转、不报错。
    const expiresAt = FIXED_NOW + 90_000;
    const appErrors: unknown[][] = [];
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation((...args: unknown[]) => {
        const first = String(args[0] ?? "");
        if (first.includes("not configured to support act")) return;
        appErrors.push(args);
      });

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/session") && method === "POST") {
          throw new TypeError("Failed to fetch");
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    await act(async () => {
      findButtonByText(IDLE_CONTINUE_LABEL)!.click();
      await Promise.resolve();
    });
    await flush();

    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain(IDLE_CONTINUE_LABEL);
    expect(document.body.textContent).not.toContain("续期中…");
    expect(appErrors).toEqual([]);

    consoleError.mockRestore();
  });

  it("(g1) expiry timer + logout HTTP 500: still force-redirect to idle login", async () => {
    // 到期路径：logout() 失败时 Guard 仍 redirectToLogin，避免卡住。
    const expiresAt = FIXED_NOW + 90_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/logout") && method === "POST") {
          return new Response("server error", { status: 500 });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    await flush();

    const logoutCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes("/api/auth/logout"),
    );
    expect(logoutCalls).toHaveLength(1);
    expect(assign).toHaveBeenCalledWith("/login?reason=idle");
  });

  it("(g2) expiry timer + logout fetch throws: still force-redirect to idle login", async () => {
    const expiresAt = FIXED_NOW + 90_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/logout") && method === "POST") {
          throw new TypeError("Failed to fetch");
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    await flush();

    expect(assign).toHaveBeenCalledWith("/login?reason=idle");
  });

  it("(h) 「立即登出」fails: stay in dialog with inline error, no idle redirect", async () => {
    const expiresAt = FIXED_NOW + 90_000;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/logout") && method === "POST") {
          return new Response("server error", { status: 500 });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    await act(async () => {
      findButtonByText(IDLE_LOGOUT_NOW_LABEL)!.click();
      await Promise.resolve();
    });
    await flush();

    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain(LOGOUT_FAILED);
    expect(document.body.textContent).toContain(IDLE_LOGOUT_NOW_LABEL);
  });

  it("(h2) after 「立即登出」failure message, expiry still force-redirects", async () => {
    // 失败提示不得阻挡到期路径的 forceIdleLogout
    const expiresAt = FIXED_NOW + 90_000;
    let logoutCalls = 0;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/logout") && method === "POST") {
          logoutCalls += 1;
          // 第一次（按钮）失败；第二次（到期）成功
          if (logoutCalls === 1) {
            return new Response("server error", { status: 500 });
          }
          return jsonResponse({ ok: true });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    await act(async () => {
      findButtonByText(IDLE_LOGOUT_NOW_LABEL)!.click();
      await Promise.resolve();
    });
    await flush();

    expect(document.body.textContent).toContain(LOGOUT_FAILED);
    expect(assign).not.toHaveBeenCalled();
    expect(logoutCalls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    await flush();

    expect(logoutCalls).toBe(2);
    expect(assign).toHaveBeenCalledWith("/login?reason=idle");
  });

  it("(i) focus stays on logout button across countdown ticks", async () => {
    const expiresAt = FIXED_NOW + 90_000;

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    const logoutBtn = findButtonByText(IDLE_LOGOUT_NOW_LABEL);
    expect(logoutBtn).not.toBeNull();
    await act(async () => {
      logoutBtn!.focus();
    });
    expect(document.activeElement).toBe(logoutBtn);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await flush();

    expect(document.activeElement).toBe(logoutBtn);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("(j) after busy ends (non-extend renew), focus remains inside dialog", async () => {
    const expiresAt = FIXED_NOW + 90_000;
    let resolveRenew: ((value: Response) => void) | null = null;

    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.includes("/api/auth/session") && method === "POST") {
          return new Promise<Response>((resolve) => {
            resolveRenew = resolve;
          });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: true,
        }),
      );
    });
    await flush();

    const continueBtn = findButtonByText(IDLE_CONTINUE_LABEL);
    expect(continueBtn).not.toBeNull();

    await act(async () => {
      continueBtn!.click();
    });
    await flush();

    // busy 期间按钮禁用，焦点可能落到 body
    expect(document.body.textContent).toContain("续期中…");
    await act(async () => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      document.body.focus();
    });

    await act(async () => {
      resolveRenew!(jsonResponse({ expiresAt }));
      await Promise.resolve();
    });
    await flush();

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(document.body.textContent).toContain(IDLE_GOT_IT_LABEL);
    expect(dialog!.contains(document.activeElement)).toBe(true);
  });

  it("clicking 立即登出 while dialog is open does not fire activity renew", async () => {
    const now = Date.now();
    const expiresAt = now + 90_000;
    const calls: string[] = [];

    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push(`${method} ${url}`);
        if (url === "/api/auth/logout" && method === "POST") {
          return jsonResponse({ ok: true });
        }
        throw new Error(`unexpected fetch ${method} ${url}`);
      },
    );

    await act(async () => {
      root.render(
        createElement(SessionIdleGuard, {
          initialSession: { expiresAt },
          disableActivity: false,
        }),
      );
    });
    await flush();

    const logoutBtn = findButtonByText(IDLE_LOGOUT_NOW_LABEL);
    expect(logoutBtn).not.toBeNull();

    await act(async () => {
      logoutBtn!.click();
    });
    await flush();

    expect(calls).toEqual(["POST /api/auth/logout"]);
  });
});
