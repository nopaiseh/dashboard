/**
 * 主域登录入口（新 passkey 须在此 RP 登记）。
 * 与 env 默认 WEBAUTHN_ORIGINS 首项一致；客户端不读服务端 env。
 */
export const PRIMARY_SITE_ORIGIN = "https://nopaiseh.com";

const INVITE_HINT =
  "此链接 15 分钟内有效，且仅可使用一次。请在新设备打开并完成登记。";

export function getInviteLinkHint(): string {
  return INVITE_HINT;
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

export type CopyResult = "copied" | "failed";

export async function copyTextToClipboard(text: string): Promise<CopyResult> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
