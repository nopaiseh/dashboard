import "server-only";

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type VerifiedAuthenticationResponse,
  type VerifiedRegistrationResponse,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import {
  getWebAuthnExpectedRpIDs,
  getWebAuthnRpID,
  getWebAuthnRpName,
  getWebAuthnOrigins,
} from "@/lib/env";

/**
 * 仅允许 ES256 / RS256。
 * SimpleWebAuthn 14 在 Node≥24.7 默认会把 ML-DSA-44 (-48) 排在首位，
 * Proton Pass 等会按该 alg 登记，随后 navigator.credentials.get 失败。
 */
export const REGISTRATION_SUPPORTED_ALGORITHM_IDS = [-7, -257] as const;

export interface StoredCredential {
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string[];
}

export function rpConfig() {
  return {
    rpID: getWebAuthnRpID(),
    rpName: getWebAuthnRpName(),
    origins: getWebAuthnOrigins(),
    expectedRPIDs: getWebAuthnExpectedRpIDs(),
  };
}

/**
 * 登录 / step-up 断言选项。
 * `rpID` 须为按 request host 从允许列表选出的值（见 `selectAuthenticationRpId`）。
 */
export async function buildLoginOptions(
  credentials: StoredCredential[],
  rpID: string,
) {
  const allowed = getWebAuthnExpectedRpIDs();
  if (!allowed.includes(rpID)) {
    throw new Error(
      `rpID "${rpID}" is not in the WebAuthn RP ID allow-list`,
    );
  }
  return generateAuthenticationOptions({
    rpID,
    allowCredentials: credentials.map((c) => ({
      id: c.credential_id,
      transports: c.transports as AuthenticatorTransport[],
    })),
    userVerification: "required",
  });
}

/**
 * 新登记始终使用主 RP ID（新 passkey 仅绑定 primary）。
 * 遗留 desk rpID 仍在配置时，desk Host 的认证选项选用 desk rpID，
 * 因此 primary 绑定的 passkey 只能在主域（nopaiseh.com）登录，不能在 desk 登录。
 */
export async function buildRegistrationOptions(
  existing: StoredCredential[],
) {
  const { rpID, rpName } = rpConfig();
  return generateRegistrationOptions({
    rpID,
    rpName,
    userName: "owner",
    userDisplayName: "本人",
    excludeCredentials: existing.map((c) => ({
      id: c.credential_id,
      transports: c.transports as AuthenticatorTransport[],
    })),
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "required",
    },
    attestationType: "none",
    supportedAlgorithmIDs: [...REGISTRATION_SUPPORTED_ALGORITHM_IDS],
  });
}

export async function verifyLoginAssertion(
  response: unknown,
  expectedChallenge: string,
  credential: StoredCredential,
): Promise<VerifiedAuthenticationResponse> {
  const { expectedRPIDs, origins } = rpConfig();
  return verifyAuthenticationResponse({
    response: response as Parameters<
      typeof verifyAuthenticationResponse
    >[0]["response"],
    expectedChallenge,
    expectedOrigin: origins,
    expectedRPID: expectedRPIDs,
    credential: {
      id: credential.credential_id,
      publicKey: Buffer.from(credential.public_key, "base64url"),
      counter: credential.counter,
      transports: credential.transports as AuthenticatorTransport[],
    },
    requireUserVerification: true,
  });
}

/**
 * 登记校验：expectedRPID 仅主 RP ID（拒绝遗留 rpID 的 attestation）；
 * expectedOrigin 仍为完整允许列表（可从 desk Origin 登记主域 passkey）。
 */
export async function verifyRegistrationAttestation(
  response: unknown,
  expectedChallenge: string,
): Promise<VerifiedRegistrationResponse> {
  const { rpID, origins } = rpConfig();
  return verifyRegistrationResponse({
    response: response as Parameters<
      typeof verifyRegistrationResponse
    >[0]["response"],
    expectedChallenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    requireUserVerification: true,
    supportedAlgorithmIDs: [...REGISTRATION_SUPPORTED_ALGORITHM_IDS],
  });
}

export function encodePublicKey(publicKey: Uint8Array): string {
  return Buffer.from(publicKey).toString("base64url");
}
