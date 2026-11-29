import "server-only";

import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { isSessionSecretConfigured } from "@/lib/env";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";
import { getServiceClient } from "@/lib/supabase/server";

async function isSessionRevoked(jti: string): Promise<boolean> {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return false;
  }
  try {
    const supabase = getServiceClient();
    const { data, error } = await supabase
      .from("revoked_sessions")
      .select("jti")
      .eq("jti", jti)
      .maybeSingle();
    if (error) {
      const code = (error as { code?: string }).code;
      // During simultaneous code + migration rollout, if revoked_sessions does not
      // exist yet (Postgres 42P01 / PostgREST PGRST205), avoid locking the owner
      // out of the entire site until the migration finishes.
      if (code === "42P01" || code === "PGRST205") {
        console.error(
          "[auth] revoked_sessions table missing; skipping revocation check until migration applies",
          { code },
        );
        return false;
      }
      // Fail closed on other DB errors in production runtime.
      return process.env.NODE_ENV === "production";
    }
    return Boolean(data);
  } catch {
    return process.env.NODE_ENV === "production";
  }
}

/**
 * 页面/API 会话校验：只验证，不写 cookie（续期在 proxy）。
 * 必须先触达 cookies()/connection()，再判断密钥——否则无密钥构建会把
 * 「跳转 /login」固化进静态壳，导致合法会话仍 307、nonce 不全。
 */
export async function requireSession(): Promise<
  | { ok: true }
  | { ok: false; status: 401; error: string }
> {
  const jar = await cookies();

  if (!isSessionSecretConfigured()) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  const session = await verifySessionToken(token);
  if (!session) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  if (session.jti && (await isSessionRevoked(session.jti))) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  return { ok: true };
}

/** 受保护布局：先 connection() 强制全动态，再验会话。 */
export async function requireSessionOrRedirect(): Promise<void> {
  await connection();
  const session = await requireSession();
  if (!session.ok) {
    redirect("/login");
  }
}
