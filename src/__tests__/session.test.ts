import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CompactSign, decodeJwt } from "jose";
import {
  SESSION_ABSOLUTE_MAX,
  SESSION_IDLE_MS,
  createSessionToken,
  isSessionActivityRequest,
  sessionTtlSeconds,
  touchSessionToken,
  verifySessionToken,
} from "@/lib/session";

const SECRET = "test-session-secret-at-least-32-chars!!";

async function signWithoutIat(nowSec: number): Promise<string> {
  const payload = new TextEncoder().encode(
    JSON.stringify({
      sub: "owner",
      typ: "session",
      lastActivity: nowSec,
      exp: nowSec + Math.floor(SESSION_IDLE_MS / 1000),
    }),
  );
  return new CompactSign(payload)
    .setProtectedHeader({ alg: "HS256" })
    .sign(new TextEncoder().encode(SECRET));
}

async function signLegacyWithoutTyp(nowSec: number): Promise<string> {
  const payload = new TextEncoder().encode(
    JSON.stringify({
      sub: "owner",
      lastActivity: nowSec,
      iat: nowSec,
      exp: nowSec + Math.floor(SESSION_IDLE_MS / 1000),
    }),
  );
  return new CompactSign(payload)
    .setProtectedHeader({ alg: "HS256" })
    .sign(new TextEncoder().encode(SECRET));
}

describe("session absolute max + sliding renew", () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.SESSION_SECRET;
  });

  it("uses a 30-minute idle window for cookie/JWT exp", () => {
    expect(SESSION_IDLE_MS).toBe(30 * 60 * 1000);
  });

  it("records iat on first login and preserves it across sliding renew", async () => {
    const issuedAt = new Date("2025-01-01T00:00:00.000Z");
    const token = await createSessionToken(issuedAt);
    const session = await verifySessionToken(token, issuedAt);
    expect(session).not.toBeNull();
    expect(session!.iat).toBe(Math.floor(issuedAt.getTime() / 1000));
    const claims = decodeJwt(token);
    expect(claims.exp).toBe(
      Math.floor(issuedAt.getTime() / 1000) + Math.floor(SESSION_IDLE_MS / 1000),
    );

    const later = new Date(issuedAt.getTime() + 20 * 60 * 1000);
    const renewed = await touchSessionToken(token, later);
    expect(renewed).not.toBeNull();
    const renewedSession = await verifySessionToken(renewed!, later);
    expect(renewedSession!.iat).toBe(session!.iat);
    expect(renewedSession!.lastActivity).toBe(
      Math.floor(later.getTime() / 1000),
    );
    expect(decodeJwt(renewed!).exp).toBe(
      Math.floor(later.getTime() / 1000) + Math.floor(SESSION_IDLE_MS / 1000),
    );
  });

  it("accepts token at 29 minutes idle and rejects at 31 minutes", async () => {
    const issuedAt = new Date("2025-01-01T00:00:00.000Z");
    const token = await createSessionToken(issuedAt);
    const at29 = new Date(issuedAt.getTime() + 29 * 60 * 1000);
    expect(await verifySessionToken(token, at29)).not.toBeNull();
    const at31 = new Date(issuedAt.getTime() + 31 * 60 * 1000);
    expect(await verifySessionToken(token, at31)).toBeNull();
    expect(await touchSessionToken(token, at31)).toBeNull();
  });

  it("treats prefetch headers as non-activity", () => {
    expect(isSessionActivityRequest(new Headers())).toBe(true);
    expect(
      isSessionActivityRequest(
        new Headers({ "next-router-prefetch": "1" }),
      ),
    ).toBe(false);
    expect(
      isSessionActivityRequest(new Headers({ purpose: "prefetch" })),
    ).toBe(false);
    expect(
      isSessionActivityRequest(new Headers({ "sec-purpose": "prefetch" })),
    ).toBe(false);
    expect(
      isSessionActivityRequest(
        new Headers({ "x-middleware-prefetch": "1" }),
      ),
    ).toBe(false);
  });

  it("rejects sessions past SESSION_ABSOLUTE_MAX even if idle is fresh", async () => {
    const issuedAt = new Date("2025-01-01T00:00:00.000Z");
    const iatSec = Math.floor(issuedAt.getTime() / 1000);

    const nearExpiry = new Date(
      issuedAt.getTime() + SESSION_ABSOLUTE_MAX - 60_000,
    );
    // 模拟滑动续期：lastActivity 新，iat 仍为首次登录
    const renewed = await createSessionToken(nearExpiry, iatSec);
    expect(await verifySessionToken(renewed, nearExpiry)).not.toBeNull();
    // JWT exp 与 cookie TTL 受绝对上限约束（约 60s，而非满 30min）
    expect(sessionTtlSeconds(iatSec, nearExpiry)).toBe(60);
    expect(decodeJwt(renewed).exp).toBe(
      Math.floor(nearExpiry.getTime() / 1000) + 60,
    );

    const pastAbsolute = new Date(
      issuedAt.getTime() + SESSION_ABSOLUTE_MAX + 1000,
    );
    expect(await verifySessionToken(renewed, pastAbsolute)).toBeNull();
    expect(await touchSessionToken(renewed, pastAbsolute)).toBeNull();
  });

  it("preserves jti across touchSessionToken and rejects prefetch;prerender as activity", async () => {
    const issuedAt = new Date("2025-01-01T00:00:00.000Z");
    const token = await createSessionToken(issuedAt);
    const verified = await verifySessionToken(token, issuedAt);
    expect(typeof verified?.jti).toBe("string");
    expect(verified?.jti?.length).toBeGreaterThan(0);

    const later = new Date("2025-01-01T00:05:00.000Z");
    const renewed = await touchSessionToken(token, later);
    const verifiedRenewed = await verifySessionToken(renewed!, later);
    expect(verifiedRenewed?.jti).toBe(verified?.jti);

    const { isSessionActivityRequest } = await import("@/lib/session");
    expect(
      isSessionActivityRequest(
        new Headers({ "sec-purpose": "prefetch;prerender" }),
      ),
    ).toBe(false);
  });

  it("rejects tokens without iat as expired", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const token = await signWithoutIat(nowSec);
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("rejects idle-expired sessions within absolute max", async () => {
    const issuedAt = new Date("2025-01-01T00:00:00.000Z");
    const token = await createSessionToken(issuedAt);
    const afterIdle = new Date(issuedAt.getTime() + SESSION_IDLE_MS + 1000);
    expect(await verifySessionToken(token, afterIdle)).toBeNull();
  });

  it("rejects legacy sessions without typ=session (re-login once)", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const token = await signLegacyWithoutTyp(nowSec);
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("rejects tokens that carry aud or purpose even with typ=session", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const withAud = await new CompactSign(
      new TextEncoder().encode(
        JSON.stringify({
          sub: "owner",
          typ: "session",
          lastActivity: nowSec,
          iat: nowSec,
          exp: nowSec + 3600,
          aud: "xjg-agent-token-stepup",
        }),
      ),
    )
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifySessionToken(withAud)).toBeNull();

    const withPurpose = await new CompactSign(
      new TextEncoder().encode(
        JSON.stringify({
          sub: "owner",
          typ: "session",
          lastActivity: nowSec,
          iat: nowSec,
          exp: nowSec + 3600,
          purpose: "agent_token_stepup",
        }),
      ),
    )
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifySessionToken(withPurpose)).toBeNull();
  });
});
