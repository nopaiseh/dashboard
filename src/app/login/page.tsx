import { connection } from "next/server";
import { LoginForm } from "@/components/qingjian/LoginForm";
import { getSiteName } from "@/lib/env";

/** 需动态渲染以接收 proxy 注入的 CSP nonce。 */
export const instant = false;

/**
 * 登录页：站名、通行密钥按钮；仅当 URL 带 invite 时显示登记入口。
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string | string[] }>;
}) {
  await connection();

  let siteName = "nopaiseh";
  try {
    siteName = getSiteName();
  } catch {
    siteName = "nopaiseh";
  }

  const params = await searchParams;
  const raw = params.invite;
  const inviteToken =
    typeof raw === "string" && raw.length > 0 ? raw : null;

  return <LoginForm siteName={siteName} inviteToken={inviteToken} />;
}
