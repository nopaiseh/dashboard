export const SESSION_SECRET_MIN_BYTES = 32;

const DEFAULT_WEBAUTHN_RP_ID = "nopaiseh.com";
const DEFAULT_WEBAUTHN_ORIGINS = "https://nopaiseh.com";
const DEFAULT_WEBAUTHN_RP_NAME = "nopaiseh";
const DEFAULT_SITE_NAME = "nopaiseh";

function isProductionBuild(): boolean {
  return process.env.NEXT_PHASE === "phase-production-build";
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    // 允许无密钥完成 next build（Vercel 编译）；运行时仍会失败
    if (isProductionBuild()) {
      if (name === "SUPABASE_URL") {
        return "https://build-placeholder.supabase.co";
      }
      return `build-placeholder-${name}`;
    }
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

/** 逗号分隔列表；去空白、丢弃空段。 */
export function parseCommaSeparatedList(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** RP ID / Host：无 scheme、无路径、无端口的 hostname。 */
export function isValidRpIdHostname(value: string): boolean {
  if (!value || value.length > 253) {
    return false;
  }
  if (
    value.includes("://") ||
    value.includes("/") ||
    value.includes(":") ||
    value.includes(" ")
  ) {
    return false;
  }
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(
    value,
  );
}

/**
 * Origin host 须等于 rpID，或为 rpID 的子域。
 * 例如 rpID=nopaiseh.com → https://nopaiseh.com 与 https://www.nopaiseh.com 合法。
 */
export function assertOriginHostMatchesRpId(
  originHost: string,
  rpID: string,
): void {
  const host = originHost.toLowerCase();
  const id = rpID.toLowerCase();
  if (host === id || host.endsWith(`.${id}`)) {
    return;
  }
  throw new Error(
    `Invalid WebAuthn origin host "${originHost}": must equal RP ID "${rpID}" or be a subdomain of it`,
  );
}

export function getSupabaseUrl(): string {
  return required("SUPABASE_URL");
}

export function getSupabaseServiceRoleKey(): string {
  return required("SUPABASE_SERVICE_ROLE_KEY");
}

/** SESSION_SECRET 须 ≥32 字节，否则视为未配置。 */
export function isSessionSecretConfigured(): boolean {
  const value = process.env.SESSION_SECRET;
  if (!value) {
    return false;
  }
  return Buffer.byteLength(value, "utf8") >= SESSION_SECRET_MIN_BYTES;
}

export function getSessionSecret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || Buffer.byteLength(value, "utf8") < SESSION_SECRET_MIN_BYTES) {
    if (isProductionBuild()) {
      return "build-placeholder-session-secret-32b!!";
    }
    throw new Error(
      `SESSION_SECRET missing or shorter than ${SESSION_SECRET_MIN_BYTES} bytes`,
    );
  }
  return value;
}

/** 唯一 RP ID：登记与认证均绑定此值。默认 nopaiseh.com。 */
export function getWebAuthnRpID(): string {
  const id = optional("WEBAUTHN_RP_ID", DEFAULT_WEBAUTHN_RP_ID)
    .trim()
    .toLowerCase();
  if (!isValidRpIdHostname(id)) {
    throw new Error(`Invalid WEBAUTHN_RP_ID: "${id}"`);
  }
  return id;
}

export function getWebAuthnRpName(): string {
  return optional("WEBAUTHN_RP_NAME", DEFAULT_WEBAUTHN_RP_NAME);
}

/**
 * Origin 允许列表（`WEBAUTHN_ORIGINS`，逗号分隔）。
 * 未设置时默认 `https://nopaiseh.com`。
 * 每项须为 https URL，且 host 等于 rpID 或其子域。
 */
export function getWebAuthnOrigins(): string[] {
  const raw = process.env.WEBAUTHN_ORIGINS;
  const entries =
    raw === undefined
      ? parseCommaSeparatedList(DEFAULT_WEBAUTHN_ORIGINS)
      : parseCommaSeparatedList(raw);

  if (entries.length === 0) {
    throw new Error("WEBAUTHN_ORIGINS resolved to an empty allow-list");
  }

  const rpID = getWebAuthnRpID();
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`Invalid WebAuthn origin: "${entry}"`);
    }
    if (url.protocol !== "https:") {
      throw new Error(
        `Invalid WebAuthn origin protocol for "${entry}": only https allowed`,
      );
    }
    if (url.username || url.password) {
      throw new Error(`Invalid WebAuthn origin (userinfo not allowed): "${entry}"`);
    }
    assertOriginHostMatchesRpId(url.hostname, rpID);
    const origin = url.origin;
    if (seen.has(origin)) {
      continue;
    }
    seen.add(origin);
    normalized.push(origin);
  }
  return normalized;
}

export function getSiteName(): string {
  return optional("SITE_NAME", DEFAULT_SITE_NAME);
}

export function hasRuntimeSecrets(): boolean {
  return Boolean(
    process.env.SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      isSessionSecretConfigured(),
  );
}
