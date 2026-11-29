import { beforeEach, describe, expect, it, vi } from "vitest";

function clearWebAuthnEnv() {
  delete process.env.WEBAUTHN_RP_ID;
  delete process.env.WEBAUTHN_LEGACY_RP_IDS;
  delete process.env.WEBAUTHN_RP_NAME;
  delete process.env.WEBAUTHN_ORIGIN;
  delete process.env.WEBAUTHN_ORIGINS;
  delete process.env.SITE_NAME;
}

describe("WebAuthn single-rpID config", () => {
  beforeEach(() => {
    vi.resetModules();
    clearWebAuthnEnv();
  });

  it("uses nopaiseh defaults when env is unset", async () => {
    const {
      getWebAuthnRpID,
      getWebAuthnOrigins,
      getWebAuthnRpName,
      getSiteName,
    } = await import("@/lib/env");

    expect(getWebAuthnRpID()).toBe("nopaiseh.com");
    expect(getWebAuthnOrigins()).toEqual(["https://nopaiseh.com"]);
    expect(getWebAuthnRpName()).toBe("nopaiseh");
    expect(getSiteName()).toBe("nopaiseh");
  });

  it("parses WEBAUTHN_ORIGINS (no singular ORIGIN fallback)", async () => {
    process.env.WEBAUTHN_ORIGIN = "https://ignored.example";
    process.env.WEBAUTHN_ORIGINS =
      "https://nopaiseh.com, https://www.nopaiseh.com";
    const { getWebAuthnOrigins } = await import("@/lib/env");
    expect(getWebAuthnOrigins()).toEqual([
      "https://nopaiseh.com",
      "https://www.nopaiseh.com",
    ]);
  });

  it("ignores WEBAUTHN_ORIGIN when WEBAUTHN_ORIGINS is unset (uses default)", async () => {
    process.env.WEBAUTHN_ORIGIN = "https://evil.example";
    delete process.env.WEBAUTHN_ORIGINS;
    const { getWebAuthnOrigins } = await import("@/lib/env");
    expect(getWebAuthnOrigins()).toEqual(["https://nopaiseh.com"]);
  });

  it("ignores leftover WEBAUTHN_LEGACY_RP_IDS and WEBAUTHN_ORIGIN without throwing", async () => {
    // Production may still have these until the owner removes them post-merge.
    process.env.WEBAUTHN_RP_ID = "nopaiseh.com";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
    process.env.WEBAUTHN_LEGACY_RP_IDS = "desk.nopaiseh.com";
    process.env.WEBAUTHN_ORIGIN = "https://desk.nopaiseh.com";

    const { getWebAuthnRpID, getWebAuthnOrigins } = await import("@/lib/env");
    expect(() => getWebAuthnRpID()).not.toThrow();
    expect(() => getWebAuthnOrigins()).not.toThrow();
    expect(getWebAuthnRpID()).toBe("nopaiseh.com");
    expect(getWebAuthnOrigins()).toEqual(["https://nopaiseh.com"]);
  });

  it("rejects origin whose host is not rpID or a subdomain of it", async () => {
    process.env.WEBAUTHN_RP_ID = "nopaiseh.com";
    process.env.WEBAUTHN_ORIGINS = "https://evil.example";
    const { getWebAuthnOrigins } = await import("@/lib/env");
    expect(() => getWebAuthnOrigins()).toThrow(/host|subdomain|RP ID/i);
  });

  it("rejects non-https origins", async () => {
    process.env.WEBAUTHN_ORIGINS = "http://nopaiseh.com";
    const { getWebAuthnOrigins } = await import("@/lib/env");
    expect(() => getWebAuthnOrigins()).toThrow(/https/i);
  });

  it("rejects garbage RP ID and origin values", async () => {
    process.env.WEBAUTHN_RP_ID = "https://not-a-host";
    const { getWebAuthnRpID } = await import("@/lib/env");
    expect(() => getWebAuthnRpID()).toThrow(/WEBAUTHN_RP_ID/);

    vi.resetModules();
    clearWebAuthnEnv();
    process.env.WEBAUTHN_ORIGINS = "not a url";
    const { getWebAuthnOrigins } = await import("@/lib/env");
    expect(() => getWebAuthnOrigins()).toThrow(/origin/i);
  });

  it("rejects empty WEBAUTHN_ORIGINS", async () => {
    process.env.WEBAUTHN_ORIGINS = "  ,  ";
    const { getWebAuthnOrigins } = await import("@/lib/env");
    expect(() => getWebAuthnOrigins()).toThrow(/empty/i);
  });
});

describe("assertSameOrigin single-origin default", () => {
  beforeEach(() => {
    vi.resetModules();
    clearWebAuthnEnv();
  });

  it("accepts the configured origin and rejects others", async () => {
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
    const { assertSameOrigin } = await import("@/lib/origin");
    expect(
      assertSameOrigin(
        new Request("https://nopaiseh.com/x", {
          headers: { origin: "https://nopaiseh.com" },
        }),
      ),
    ).toEqual({ ok: true });
    expect(
      assertSameOrigin(
        new Request("https://nopaiseh.com/x", {
          headers: { origin: "https://desk.nopaiseh.com" },
        }),
      ).ok,
    ).toBe(false);
    expect(
      assertSameOrigin(
        new Request("https://nopaiseh.com/x", {
          headers: { origin: "https://evil.example" },
        }),
      ).ok,
    ).toBe(false);
  });
});

describe("registration and authentication use single rpID", () => {
  beforeEach(() => {
    vi.resetModules();
    clearWebAuthnEnv();
    process.env.WEBAUTHN_RP_ID = "nopaiseh.com";
    process.env.WEBAUTHN_ORIGINS = "https://nopaiseh.com";
    process.env.WEBAUTHN_RP_NAME = "nopaiseh";
  });

  it("registration options use the single rpID", async () => {
    const generateRegistrationOptions = vi.fn().mockResolvedValue({
      challenge: "chal",
      rp: { name: "nopaiseh", id: "nopaiseh.com" },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
    });
    vi.doMock("@simplewebauthn/server", () => ({
      generateRegistrationOptions,
      generateAuthenticationOptions: vi.fn(),
      verifyAuthenticationResponse: vi.fn(),
      verifyRegistrationResponse: vi.fn(),
    }));

    const { buildRegistrationOptions } = await import("@/lib/webauthn");
    await buildRegistrationOptions([]);
    expect(generateRegistrationOptions).toHaveBeenCalledWith(
      expect.objectContaining({ rpID: "nopaiseh.com" }),
    );
  });

  it("authentication options use the single rpID (no host selection)", async () => {
    const generateAuthenticationOptions = vi.fn().mockResolvedValue({
      challenge: "chal",
      rpId: "nopaiseh.com",
    });
    vi.doMock("@simplewebauthn/server", () => ({
      generateRegistrationOptions: vi.fn(),
      generateAuthenticationOptions,
      verifyAuthenticationResponse: vi.fn(),
      verifyRegistrationResponse: vi.fn(),
    }));

    const { buildLoginOptions } = await import("@/lib/webauthn");
    await buildLoginOptions([]);
    expect(generateAuthenticationOptions).toHaveBeenCalledWith(
      expect.objectContaining({ rpID: "nopaiseh.com" }),
    );
  });

  it("authentication verification expects the single rpID and origins list", async () => {
    const verifyAuthenticationResponse = vi.fn().mockResolvedValue({
      verified: false,
    });
    vi.doMock("@simplewebauthn/server", () => ({
      generateRegistrationOptions: vi.fn(),
      generateAuthenticationOptions: vi.fn(),
      verifyAuthenticationResponse,
      verifyRegistrationResponse: vi.fn(),
    }));

    const { verifyLoginAssertion } = await import("@/lib/webauthn");

    await verifyLoginAssertion(
      { id: "cred-fixture" },
      "chal",
      {
        credential_id: "cred-fixture",
        public_key: Buffer.from("pk").toString("base64url"),
        counter: 0,
        transports: [],
      },
    );
    expect(verifyAuthenticationResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedRPID: "nopaiseh.com",
        expectedOrigin: ["https://nopaiseh.com"],
      }),
    );
  });

  it("registration verification expects the single rpID and origins list", async () => {
    const verifyRegistrationResponse = vi.fn().mockResolvedValue({
      verified: false,
    });
    vi.doMock("@simplewebauthn/server", () => ({
      generateRegistrationOptions: vi.fn(),
      generateAuthenticationOptions: vi.fn(),
      verifyAuthenticationResponse: vi.fn(),
      verifyRegistrationResponse,
    }));

    const { verifyRegistrationAttestation } = await import("@/lib/webauthn");

    await verifyRegistrationAttestation(
      { id: "att-fixture" },
      "chal",
    );
    expect(verifyRegistrationResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedRPID: "nopaiseh.com",
        expectedOrigin: ["https://nopaiseh.com"],
      }),
    );
  });
});
