/**
 * 主域登录入口（新 passkey 须在此 RP 登记）。
 * 与 env 默认 WEBAUTHN_ORIGINS 首项一致；客户端不读服务端 env。
 */
export const PRIMARY_SITE_ORIGIN = "https://nopaiseh.com";

/** 与 validation.ts registerOptionsSchema.token.max 一致。 */
export const INVITE_TOKEN_MAX_LENGTH = 512;

const INVITE_HINT_FALLBACK =
  "此链接短期内有效，且仅可使用一次。请在新设备打开并完成登记。";

/**
 * 根据签发接口返回的 expires_at 生成提示；缺失/无效则回退通用文案。
 * 不把 token 写入 storage / 日志。
 */
export function getInviteLinkHint(expiresAt?: string | null): string {
  if (expiresAt) {
    const end = Date.parse(expiresAt);
    if (!Number.isNaN(end)) {
      const mins = Math.max(1, Math.round((end - Date.now()) / 60_000));
      return `此链接约 ${mins} 分钟内有效，且仅可使用一次。请在新设备打开并完成登记。`;
    }
  }
  return INVITE_HINT_FALLBACK;
}

/** 从 search 解析 invite；超长（>512）视为无效。 */
export function parseInviteFromSearch(search: string): string | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const token = params.get("invite");
  if (!token || token.length === 0) return null;
  if (token.length > INVITE_TOKEN_MAX_LENGTH) return null;
  return token;
}

/** 生成主域登录页的一次性登记链接（不写入 storage、不打日志）。 */
export function buildDeviceInviteUrl(
  token: string,
  origin: string = PRIMARY_SITE_ORIGIN,
): string {
  const base = origin.replace(/\/$/, "");
  const url = new URL(`${base}/login`);
  url.searchParams.set("invite", token);
  return url.toString();
}

/** 去掉 invite 查询参数后的登录路径（供 history.replaceState）。 */
export function loginPathWithoutInvite(
  pathname: string = "/login",
  search: string = "",
): string {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  params.delete("invite");
  const q = params.toString();
  return q ? `${pathname}?${q}` : pathname;
}

/** 从当前地址栏清除 invite，不经过路由库（避免把 token 记入 history state）。 */
export function clearInviteFromLocation(): void {
  if (typeof window === "undefined") return;
  const next = loginPathWithoutInvite(
    window.location.pathname,
    window.location.search,
  );
  window.history.replaceState(null, "", next);
}

/**
 * 页面加载时：从地址栏读入 invite（校验长度），立刻 replaceState 清掉。
 * 成功/失败/中途离开都不留在地址栏或历史记录。
 */
export function readAndClearInviteFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const token = parseInviteFromSearch(window.location.search);
  if (window.location.search.includes("invite=")) {
    clearInviteFromLocation();
  }
  return token;
}

export type CopyResult = "copied" | "failed";

export async function copyTextToClipboard(text: string): Promise<CopyResult> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
