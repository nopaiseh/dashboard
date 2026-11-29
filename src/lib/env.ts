export const SESSION_SECRET_MIN_BYTES = 32;

const DEFAULT_WEBAUTHN_RP_ID = "nopaiseh.com";
const DEFAULT_WEBAUTHN_LEGACY_RP_IDS = "desk.nopaiseh.com";
const DEFAULT_WEBAUTHN_ORIGINS =
  "https://nopaiseh.com,https://desk.nopaiseh.com";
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
 * legacy 须等于 primary，或为 primary 的子域（primary 为其可注册后缀）。
 * 例如 primary=nopaiseh.com、legacy=desk.nopaiseh.com 合法；
 * primary=desk.nopaiseh.com、legacy=nopaiseh.com 非法。
 */
export function assertLegacyRpIdRelationship(
  primary: string,
  legacy: string,
): void {
  const p = primary.toLowerCase();
  const l = legacy.toLowerCase();
  if (l === p || l.endsWith(`.${p}`)) {
    return;
  }
  throw new Error(
    `Invalid WEBAUTHN_LEGACY_RP_IDS entry "${legacy}": must equal primary RP ID "${primary}" or be a subdomain of it`,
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

/** 主 RP ID：新登记始终绑定此值。 */
export function getWebAuthnRpID(): string {
  const id = optional("WEBAUTHN_RP_ID", DEFAULT_WEBAUTHN_RP_ID)
    .trim()
    .toLowerCase();
  if (!isValidRpIdHostname(id)) {
    throw new Error(`Invalid WEBAUTHN_RP_ID: "${id}"`);
  }
  return id;
}

/**
 * 额外/遗留 RP ID 列表（不含 primary）。
 * 未设置 `WEBAUTHN_LEGACY_RP_IDS` 时默认 `desk.nopaiseh.com`；
 * 显式设为空字符串则无遗留项。
 */
export function getWebAuthnLegacyRpIDs(): string[] {
  const primary = getWebAuthnRpID();
  const raw = process.env.WEBAUTHN_LEGACY_RP_IDS;
  const entries =
    raw === undefined
      ? parseCommaSeparatedList(DEFAULT_WEBAUTHN_LEGACY_RP_IDS)
      : parseCommaSeparatedList(raw);

  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const id = entry.toLowerCase();
    if (!isValidRpIdHostname(id)) {
      throw new Error(`Invalid WEBAUTHN_LEGACY_RP_IDS entry: "${entry}"`);
    }
    assertLegacyRpIdRelationship(primary, id);
    if (id === primary || seen.has(id)) {
      continue;
    }
    seen.add(id);
    result.push(id);
  }
  return result;
}

/** 校验用 RP ID 允许列表：[primary, ...legacy]。 */
export function getWebAuthnExpectedRpIDs(): string[] {
  return [getWebAuthnRpID(), ...getWebAuthnLegacyRpIDs()];
}

export function getWebAuthnRpName(): string {
  return optional("WEBAUTHN_RP_NAME", DEFAULT_WEBAUTHN_RP_NAME);
}

/**
 * Origin 允许列表。
 * 优先 `WEBAUTHN_ORIGINS`（逗号分隔）；未设置则回退 `WEBAUTHN_ORIGIN`；
 * 二者皆未设置则默认主站 + desk。
 */
export function getWebAuthnOrigins(): string[] {
  const rawMulti = process.env.WEBAUTHN_ORIGINS;
  let entries: string[];
  if (rawMulti !== undefined) {
    entries = parseCommaSeparatedList(rawMulti);
  } else if (process.env.WEBAUTHN_ORIGIN) {
    entries = parseCommaSeparatedList(process.env.WEBAUTHN_ORIGIN);
  } else {
    entries = parseCommaSeparatedList(DEFAULT_WEBAUTHN_ORIGINS);
  }

  if (entries.length === 0) {
    throw new Error(
      "WEBAUTHN_ORIGINS / WEBAUTHN_ORIGIN resolved to an empty allow-list",
    );
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`Invalid WebAuthn origin: "${entry}"`);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error(
        `Invalid WebAuthn origin protocol for "${entry}": only http(s) allowed`,
      );
    }
    if (url.username || url.password) {
      throw new Error(`Invalid WebAuthn origin (userinfo not allowed): "${entry}"`);
    }
    const origin = url.origin;
    if (seen.has(origin)) {
      continue;
    }
    seen.add(origin);
    normalized.push(origin);
  }
  return normalized;
}

/**
 * 兼容单 Origin 读取：返回允许列表首项。
 * 写操作 Origin 校验请用 `getWebAuthnOrigins()`。
 */
export function getWebAuthnOrigin(): string {
  return getWebAuthnOrigins()[0]!;
}

/**
 * 从 Host 头取出 hostname（去端口、小写）。
 * 不在 RP ID 允许列表内的 host 由 `selectAuthenticationRpId` 拒绝。
 */
export function normalizeRequestHost(
  hostHeader: string | null | undefined,
): string | null {
  if (!hostHeader) {
    return null;
  }
  const first = hostHeader.split(",")[0]?.trim();
  if (!first) {
    return null;
  }
  if (first.startsWith("[")) {
    const end = first.indexOf("]");
    if (end < 0) {
      return null;
    }
    return first.slice(1, end).toLowerCase();
  }
  const host = first.split(":")[0]?.trim().toLowerCase();
  return host || null;
}

/**
 * 认证选项的单一 rpId：仅当 request host 落在已配置 RP ID 允许列表时返回该 host。
 * 未知 Host 一律拒绝（不信任任意 Host 头）。
 */
export function selectAuthenticationRpId(
  hostHeader: string | null | undefined,
): string {
  const host = normalizeRequestHost(hostHeader);
  const allowed = getWebAuthnExpectedRpIDs();
  if (!host || !allowed.includes(host)) {
    throw new Error(
      host
        ? `Request host "${host}" is not in the WebAuthn RP ID allow-list`
        : "Missing request Host header for WebAuthn RP ID selection",
    );
  }
  return host;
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
