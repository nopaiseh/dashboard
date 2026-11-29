import { connection } from "next/server";
import { LoginForm } from "@/components/qingjian/LoginForm";
import { getSiteName } from "@/lib/env";

/** 需动态渲染以接收 proxy 注入的 CSP nonce。 */
export const instant = false;

/**
 * 登录页：站名、通行密钥按钮。
 * invite 由客户端从 window.location 读取并立刻从地址栏清除，不经服务端 props（避免进页面载荷）。
 */
export default async function LoginPage() {
  await connection();

  let siteName = "nopaiseh";
  try {
    siteName = getSiteName();
  } catch {
    siteName = "nopaiseh";
  }

  return <LoginForm siteName={siteName} />;
}
