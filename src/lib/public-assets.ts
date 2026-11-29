/**
 * public/ 静态资源白名单（与仓库 public/ 目录一致）。
 * 扩展名放行仅限此集合，避免任意 *.ext 绕过鉴权。
 */
export const PUBLIC_STATIC_FILES: ReadonlySet<string> = new Set([
  "/file.svg",
  "/globe.svg",
  "/next.svg",
  "/vercel.svg",
  "/window.svg",
  "/manifest.webmanifest",
  "/icon.png",
  "/apple-icon.png",
]);

/** /brand/ 下仅放行带静态扩展名的文件（不含路径穿越）。 */
const BRAND_STATIC_EXT = /\.(?:png|svg|jpe?g|webp|ico|gif|woff2?)$/i;

export function isPublicStaticAsset(pathname: string): boolean {
  if (PUBLIC_STATIC_FILES.has(pathname)) {
    return true;
  }
  if (!pathname.startsWith("/brand/")) {
    return false;
  }
  if (pathname.includes("..") || pathname.includes("%2e")) {
    return false;
  }
  const rest = pathname.slice("/brand/".length);
  if (!rest || rest.includes("/")) {
    // 仅放行一层：/brand/<file.ext>
    return false;
  }
  return BRAND_STATIC_EXT.test(pathname);
}
