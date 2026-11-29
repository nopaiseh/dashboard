import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("session-client", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("computeIdlePlan / formatCountdown / shouldAnnounceCountdown", async () => {
    const {
      computeIdlePlan,
      formatCountdown,
      shouldAnnounceCountdown,
      IDLE_WARN_MS,
    } = await import("@/lib/ui/session-client");

    const now = 1_000_000;
    const far = computeIdlePlan(now + 10 * 60_000, now);
    expect(far.showWarn).toBe(false);
    expect(far.msUntilWarn).toBe(10 * 60_000 - IDLE_WARN_MS);
    expect(far.remainingMs).toBe(10 * 60_000);

    const near = computeIdlePlan(now + 90_000, now);
    expect(near.showWarn).toBe(true);
    expect(near.msUntilWarn).toBe(0);
    expect(near.remainingMs).toBe(90_000);

    const gone = computeIdlePlan(now - 1, now);
    expect(gone.remainingMs).toBe(0);
    expect(gone.showWarn).toBe(false);

    expect(formatCountdown(125_000)).toBe("02:05");
    expect(formatCountdown(0)).toBe("00:00");

    expect(shouldAnnounceCountdown(90_000, null)).toBe(true);
    expect(shouldAnnounceCountdown(90_000, 90)).toBe(false);
    expect(shouldAnnounceCountdown(60_000, 90)).toBe(true);
    expect(shouldAnnounceCountdown(9_000, 10)).toBe(true);
    expect(shouldAnnounceCountdown(45_000, 60)).toBe(false);
  });

  it("recomputes remaining time after sleep/wake clock jump", async () => {
    const { computeIdlePlan } = await import("@/lib/ui/session-client");
    const issuedAt = 1_000_000;
    const expiresAt = issuedAt + 10 * 60_000;
    // 休眠约 9 分钟后唤醒：剩余约 1 分钟，应进入提醒窗口
    const afterWake = issuedAt + 9 * 60_000;
    const plan = computeIdlePlan(expiresAt, afterWake);
    expect(plan.remainingMs).toBe(60_000);
    expect(plan.showWarn).toBe(true);
    expect(plan.msUntilWarn).toBe(0);
  });

  it("didExpiresAtExtend detects absolute-cap non-extension", async () => {
    const { didExpiresAtExtend } = await import("@/lib/ui/session-client");
    expect(didExpiresAtExtend(100, 200)).toBe(true);
    expect(didExpiresAtExtend(200, 200)).toBe(false);
    expect(didExpiresAtExtend(200, 199)).toBe(false);
  });

  it("getSession returns null when API unavailable (404) without redirect", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", {
      location: {
        pathname: "/",
        assign,
        origin: "http://localhost",
        href: "http://localhost/",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("not found", { status: 404 })),
    );

    const { getSession, resetRedirectGateForTest } =
      await import("@/lib/ui/session-client");
    resetRedirectGateForTest();
    await expect(getSession()).resolves.toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it("getSession / renewSession degrade on 403 without redirect", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", {
      location: {
        pathname: "/",
        assign,
        origin: "http://localhost",
        href: "http://localhost/",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("forbidden", { status: 403 })),
    );

    const { getSession, renewSession, resetRedirectGateForTest } =
      await import("@/lib/ui/session-client");
    resetRedirectGateForTest();
    await expect(getSession()).resolves.toBeNull();
    await expect(renewSession()).resolves.toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it("getSession redirects on 401", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", {
      location: {
        pathname: "/pending",
        assign,
        origin: "http://localhost",
        href: "http://localhost/pending",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("{}", { status: 401 })),
    );

    const { getSession, resetRedirectGateForTest } =
      await import("@/lib/ui/session-client");
    resetRedirectGateForTest();
    await expect(getSession()).resolves.toBeNull();
    expect(assign).toHaveBeenCalledWith("/login?reason=idle");
  });

  it("getSession parses expiresAt", async () => {
    vi.stubGlobal("window", {
      location: {
        pathname: "/",
        assign: vi.fn(),
        origin: "http://localhost",
        href: "http://localhost/",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ expiresAt: 1_700_000_000_000 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const { getSession, resetRedirectGateForTest } =
      await import("@/lib/ui/session-client");
    resetRedirectGateForTest();
    await expect(getSession()).resolves.toEqual({
      expiresAt: 1_700_000_000_000,
    });
  });

  it("renewSession broadcasts renewed and sessionFetch redirects on 401 for /api/", async () => {
    const listeners: Array<(ev: MessageEvent) => void> = [];
    const postMessage = vi.fn((data: unknown) => {
      for (const fn of listeners) fn({ data } as MessageEvent);
    });
    class FakeBroadcastChannel {
      name: string;
      constructor(name: string) {
        this.name = name;
      }
      addEventListener(type: string, fn: (ev: MessageEvent) => void) {
        if (type === "message") listeners.push(fn);
      }
      removeEventListener(type: string, fn: (ev: MessageEvent) => void) {
        if (type === "message") {
          const i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        }
      }
      postMessage(data: unknown) {
        postMessage(data);
      }
      close() {}
    }

    const storage: Record<string, string> = {};
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    vi.stubGlobal("window", {
      location: {
        pathname: "/",
        assign: vi.fn(),
        origin: "http://localhost",
        href: "http://localhost/",
      },
      localStorage: {
        setItem: (k: string, v: string) => {
          storage[k] = v;
        },
        removeItem: (k: string) => {
          delete storage[k];
        },
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ expiresAt: 42 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 401 }));

    vi.stubGlobal("fetch", fetchMock);

    const mod = await import("@/lib/ui/session-client");
    mod.resetSessionChannelForTest();
    mod.resetRedirectGateForTest();

    const seen: unknown[] = [];
    const unsub = mod.subscribeSessionBroadcast((msg) => seen.push(msg));

    await expect(mod.renewSession()).resolves.toEqual({ expiresAt: 42 });
    expect(seen).toEqual([{ type: "renewed", expiresAt: 42 }]);
    expect(postMessage).toHaveBeenCalled();

    const assign = vi.fn();
    (
      window as unknown as {
        location: {
          pathname: string;
          assign: typeof assign;
          origin: string;
          href: string;
        };
      }
    ).location = {
      pathname: "/todo",
      assign,
      origin: "http://localhost",
      href: "http://localhost/todo",
    };
    mod.resetRedirectGateForTest();
    await mod.sessionFetch("/api/items/x");
    expect(assign).toHaveBeenCalledWith("/login?reason=idle");

    // 非同源 /api/ 或非 /api/：401 不跳转
    assign.mockClear();
    mod.resetRedirectGateForTest();
    await mod.sessionFetch("https://example.com/api/x");
    expect(assign).not.toHaveBeenCalled();

    unsub();
  });

  it("isSameOriginApiPath only matches same-origin /api/", async () => {
    vi.stubGlobal("window", {
      location: {
        origin: "https://nopaiseh.com",
        href: "https://nopaiseh.com/pending",
      },
    });
    const { isSameOriginApiPath } = await import("@/lib/ui/session-client");
    expect(isSameOriginApiPath("/api/items/1")).toBe(true);
    expect(isSameOriginApiPath("https://nopaiseh.com/api/auth/session")).toBe(
      true,
    );
    expect(isSameOriginApiPath("/login")).toBe(false);
    expect(isSameOriginApiPath("https://evil.example/api/x")).toBe(false);
  });

  it("logout success broadcasts reason; failure does not broadcast or redirect", async () => {
    const storageSet = vi.fn();
    const storageRemove = vi.fn();
    const assign = vi.fn();
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", {
      location: {
        pathname: "/",
        assign,
        origin: "http://localhost",
        href: "http://localhost/",
      },
      localStorage: {
        setItem: storageSet,
        removeItem: storageRemove,
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("nope", { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const {
      logout,
      resetRedirectGateForTest,
      resetSessionChannelForTest,
      SESSION_STORAGE_KEY,
    } = await import("@/lib/ui/session-client");
    resetSessionChannelForTest();
    resetRedirectGateForTest();

    await expect(logout({ reason: "manual" })).resolves.toBe(false);
    expect(storageSet).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();

    await expect(
      logout({ reason: "manual", skipRedirect: true }),
    ).resolves.toBe(true);
    expect(storageSet).toHaveBeenCalled();
    const payload = String(storageSet.mock.calls[0]?.[1] ?? "");
    expect(storageSet.mock.calls[0]?.[0]).toBe(SESSION_STORAGE_KEY);
    expect(payload).toContain('"type":"logout"');
    expect(payload).toContain('"reason":"manual"');
    expect(storageRemove).toHaveBeenCalledWith(SESSION_STORAGE_KEY);
  });

  it("subscribeSessionBroadcast ignores illegal localStorage payloads", async () => {
    const storageHandlers: Array<(ev: StorageEvent) => void> = [];
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", {
      location: {
        pathname: "/",
        assign: vi.fn(),
        origin: "http://localhost",
        href: "http://localhost/",
      },
      localStorage: {
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      addEventListener: (type: string, fn: (ev: StorageEvent) => void) => {
        if (type === "storage") storageHandlers.push(fn);
      },
      removeEventListener: (type: string, fn: (ev: StorageEvent) => void) => {
        if (type === "storage") {
          const i = storageHandlers.indexOf(fn);
          if (i >= 0) storageHandlers.splice(i, 1);
        }
      },
    });

    const {
      subscribeSessionBroadcast,
      SESSION_STORAGE_KEY,
      resetSessionChannelForTest,
      parseBroadcast,
    } = await import("@/lib/ui/session-client");
    resetSessionChannelForTest();

    expect(parseBroadcast(null)).toBeNull();
    expect(parseBroadcast({ type: "nope" })).toBeNull();
    expect(parseBroadcast({ type: "renewed", expiresAt: "x" })).toBeNull();
    expect(parseBroadcast({ type: "logout" })).toEqual({
      type: "logout",
      reason: "manual",
    });
    expect(parseBroadcast({ type: "logout", reason: "idle" })).toEqual({
      type: "logout",
      reason: "idle",
    });

    const seen: unknown[] = [];
    const unsub = subscribeSessionBroadcast((msg) => seen.push(msg));
    expect(storageHandlers.length).toBe(1);
    // 非法 JSON 不应抛错
    expect(() => {
      storageHandlers[0]!({
        key: SESSION_STORAGE_KEY,
        newValue: "{not-json",
      } as StorageEvent);
    }).not.toThrow();
    expect(seen).toEqual([]);

    storageHandlers[0]!({
      key: SESSION_STORAGE_KEY,
      newValue: JSON.stringify({ type: "renewed", expiresAt: 99, _t: 1 }),
    } as StorageEvent);
    expect(seen).toEqual([{ type: "renewed", expiresAt: 99 }]);
    unsub();
  });

  it("loginPathWithReason only adds idle query for idle logout", async () => {
    const { loginPathWithReason } = await import("@/lib/ui/session-client");
    expect(loginPathWithReason("idle")).toBe("/login?reason=idle");
    expect(loginPathWithReason("manual")).toBe("/login");
    expect(loginPathWithReason()).toBe("/login");
  });
});
