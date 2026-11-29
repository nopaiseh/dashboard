import { beforeEach, describe, expect, it, vi } from "vitest";

function clearWebAuthnEnv() {
  delete process.env.WEBAUTHN_RP_ID;
  delete process.env.WEBAUTHN_LEGACY_RP_IDS;
  delete process.env.WEBAUTHN_RP_NAME;
  delete process.env.WEBAUTHN_ORIGIN;
  delete process.env.WEBAUTHN_ORIGINS;
  delete process.env.SITE_NAME;
}

/** 模拟生产仍显式指向 desk 的配置（无 LEGACY / ORIGINS）。 */
function setProdDeskOnlyEnv() {
  process.env.WEBAUTHN_RP_ID = "desk.nopaiseh.com";
  process.env.WEBAUTHN_RP_NAME = "desk-name";
  process.env.WEBAUTHN_ORIGIN = "https://desk.nopaiseh.com";
  delete process.env.WEBAUTHN_LEGACY_RP_IDS;
  delete process.env.WEBAUTHN_ORIGINS;
}

describe("WebAuthn RP transition config", () => {
  beforeEach(() => {
    vi.resetModules();
    clearWebAuthnEnv();
  });

  it("uses nopaiseh defaults when env is unset", async () => {
    const {
      getWebAuthnRpID,
      getWebAuthnLegacyRpIDs,
      getWebAuthnExpectedRpIDs,
      getWebAuthnOrigins,
      getWebAuthnRpName,
      getSiteName,
    } = await import("@/lib/env");

    expect(getWebAuthnRpID()).toBe("nopaiseh.com");
    expect(getWebAuthnLegacyRpIDs()).toEqual(["desk.nopaiseh.com"]);
    expect(getWebAuthnExpectedRpIDs()).toEqual([
      "nopaiseh.com",
      "desk.nopaiseh.com",
    ]);
    expect(getWebAuthnOrigins()).toEqual([
      "https://nopaiseh.com",
      "https://desk.nopaiseh.com",
    ]);
    expect(getWebAuthnRpName()).toBe("nopaiseh");
    expect(getSiteName()).toBe("nopaiseh");
  });

  it("keeps desk-only behaviour when only legacy env vars are set", async () => {
    setProdDeskOnlyEnv();
    const {
      getWebAuthnRpID,
      getWebAuthnLegacyRpIDs,
      getWebAuthnExpectedRpIDs,
      getWebAuthnOrigins,
      getWebAuthnOrigin,
    } = await import("@/lib/env");

    expect(getWebAuthnRpID()).toBe("desk.nopaiseh.com");
    // 默认 legacy 与 primary 相同 → 去重后为空
    expect(getWebAuthnLegacyRpIDs()).toEqual([]);
    expect(getWebAuthnExpectedRpIDs()).toEqual(["desk.nopaiseh.com"]);
    expect(getWebAuthnOrigins()).toEqual(["https://desk.nopaiseh.com"]);
    expect(getWebAuthnOrigin()).toBe("https://desk.nopaiseh.com");
  });

  it("parses WEBAUTHN_ORIGINS over WEBAUTHN_ORIGIN", async () => {
    process.env.WEBAUTHN_ORIGIN = "https://desk.nopaiseh.com";
    process.env.WEBAUTHN_ORIGINS =
      "https://nopaiseh.com, https://desk.nopaiseh.com";
    const { getWebAuthnOrigins } = await import("@/lib/env");
    expect(getWebAuthnOrigins()).toEqual([
      "https://nopaiseh.com",
      "https://desk.nopaiseh.com",
    ]);
  });

  it("treats explicit empty WEBAUTHN_LEGACY_RP_IDS as no legacy", async () => {
    process.env.WEBAUTHN_RP_ID = "nopaiseh.com";
    process.env.WEBAUTHN_LEGACY_RP_IDS = "";
    const { getWebAuthnLegacyRpIDs, getWebAuthnExpectedRpIDs } =
      await import("@/lib/env");
    expect(getWebAuthnLegacyRpIDs()).toEqual([]);
    expect(getWebAuthnExpectedRpIDs()).toEqual(["nopaiseh.com"]);
  });

  it("rejects legacy rpID that is not primary or a subdomain of it", async () => {
    process.env.WEBAUTHN_RP_ID = "nopaiseh.com";
    process.env.WEBAUTHN_LEGACY_RP_IDS = "evil.example";
    const { getWebAuthnLegacyRpIDs } = await import("@/lib/env");
    expect(() => getWebAuthnLegacyRpIDs()).toThrow(/legacy|subdomain|primary/i);
  });

  it("rejects primary that is a subdomain while legacy is the parent", async () => {
    process.env.WEBAUTHN_RP_ID = "desk.nopaiseh.com";
    process.env.WEBAUTHN_LEGACY_RP_IDS = "nopaiseh.com";
    const { getWebAuthnLegacyRpIDs } = await import("@/lib/env");
    expect(() => getWebAuthnLegacyRpIDs()).toThrow(/legacy|subdomain|primary/i);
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
});

describe("selectAuthenticationRpId", () => {
  beforeEach(() => {
    vi.resetModules();
    clearWebAuthnEnv();
    process.env.WEBAUTHN_RP_ID = "nopaiseh.com";
    process.env.WEBAUTHN_LEGACY_RP_IDS = "desk.nopaiseh.com";
  });

  it("selects legacy rpId on desk host and primary on apex", async () => {
    const { selectAuthenticationRpId } = await import("@/lib/env");
    expect(selectAuthenticationRpId("desk.nopaiseh.com")).toBe(
      "desk.nopaiseh.com",
    );
    expect(selectAuthenticationRpId("desk.nopaiseh.com:443")).toBe(
      "desk.nopaiseh.com",
    );
    expect(selectAuthenticationRpId("nopaiseh.com")).toBe("nopaiseh.com");
  });

  it("rejects unknown hosts", async () => {
    const { selectAuthenticationRpId } = await import("@/lib/env");
    expect(() => selectAuthenticationRpId("evil.example")).toThrow(/allow-list/i);
    expect(() => selectAuthenticationRpId("www.nopaiseh.com")).toThrow(
      /allow-list/i,
    );
    expect(() => selectAuthenticationRpId(null)).toThrow(/Host/i);
  });

  it("rejects desk host once legacy is cleared", async () => {
    process.env.WEBAUTHN_LEGACY_RP_IDS = "";
    const { selectAuthenticationRpId } = await import("@/lib/env");
    expect(() => selectAuthenticationRpId("desk.nopaiseh.com")).toThrow(
      /allow-list/i,
    );
    expect(selectAuthenticationRpId("nopaiseh.com")).toBe("nopaiseh.com");
  });
});

describe("assertSameOrigin multi-origin", () => {
  beforeEach(() => {
    vi.resetModules();
    clearWebAuthnEnv();
    process.env.WEBAUTHN_ORIGINS =
      "https://nopaiseh.com,https://desk.nopaiseh.com";
  });

  it("accepts either configured origin and rejects others", async () => {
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
        new Request("https://desk.nopaiseh.com/x", {
          headers: { origin: "https://desk.nopaiseh.com" },
        }),
      ),
    ).toEqual({ ok: true });
    expect(
      assertSameOrigin(
        new Request("https://nopaiseh.com/x", {
          headers: { origin: "https://evil.example" },
        }),
      ).ok,
    ).toBe(false);
  });
});

describe("registration vs authentication rpID", () => {
  beforeEach(() => {
    vi.resetModules();
    clearWebAuthnEnv();
    process.env.WEBAUTHN_RP_ID = "nopaiseh.com";
    process.env.WEBAUTHN_LEGACY_RP_IDS = "desk.nopaiseh.com";
    process.env.WEBAUTHN_ORIGINS =
      "https://nopaiseh.com,https://desk.nopaiseh.com";
    process.env.WEBAUTHN_RP_NAME = "nopaiseh";
  });

  it("registration options always use primary rpID", async () => {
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

  it("authentication options use the host-selected rpID", async () => {
    const generateAuthenticationOptions = vi.fn().mockResolvedValue({
      challenge: "chal",
      rpId: "desk.nopaiseh.com",
    });
    vi.doMock("@simplewebauthn/server", () => ({
      generateRegistrationOptions: vi.fn(),
      generateAuthenticationOptions,
      verifyAuthenticationResponse: vi.fn(),
      verifyRegistrationResponse: vi.fn(),
    }));

    const { buildLoginOptions } = await import("@/lib/webauthn");
    await buildLoginOptions([], "desk.nopaiseh.com");
    expect(generateAuthenticationOptions).toHaveBeenCalledWith(
      expect.objectContaining({ rpID: "desk.nopaiseh.com" }),
    );

    await buildLoginOptions([], "nopaiseh.com");
    expect(generateAuthenticationOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ rpID: "nopaiseh.com" }),
    );
  });

  it("rejects authentication options rpID outside the allow-list", async () => {
    vi.doMock("@simplewebauthn/server", () => ({
      generateRegistrationOptions: vi.fn(),
      generateAuthenticationOptions: vi.fn(),
      verifyAuthenticationResponse: vi.fn(),
      verifyRegistrationResponse: vi.fn(),
    }));
    const { buildLoginOptions } = await import("@/lib/webauthn");
    await expect(buildLoginOptions([], "evil.example")).rejects.toThrow(
      /allow-list/i,
    );
  });

  it("authentication verification accepts primary and legacy rpIDs", async () => {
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
        expectedRPID: ["nopaiseh.com", "desk.nopaiseh.com"],
        expectedOrigin: [
          "https://nopaiseh.com",
          "https://desk.nopaiseh.com",
        ],
      }),
    );
  });

  it("registration verification expects only primary rpID (legacy attestation rejected)", async () => {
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

    // Fake fixture only: assert expectedRPID is primary alone so a
    // desk-bound attestation would fail SimpleWebAuthn's rpID check.
    await verifyRegistrationAttestation(
      { id: "att-fixture-legacy-rpid" },
      "chal",
    );
    expect(verifyRegistrationResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedRPID: "nopaiseh.com",
        expectedOrigin: [
          "https://nopaiseh.com",
          "https://desk.nopaiseh.com",
        ],
      }),
    );
    const arg = verifyRegistrationResponse.mock.calls[0][0] as {
      expectedRPID: string | string[];
    };
    expect(arg.expectedRPID).toBe("nopaiseh.com");
    expect(arg.expectedRPID).not.toEqual(
      expect.arrayContaining(["desk.nopaiseh.com"]),
    );
  });
});
