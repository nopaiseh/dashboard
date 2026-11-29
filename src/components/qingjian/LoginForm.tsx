"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { NopaisehWordmarkFull } from "@/components/brand";
import {
  LOCKOUT_MESSAGE,
  REGISTER_INVITE_ERROR,
  REGISTER_INVITE_SUCCESS,
} from "@/lib/ui/labels";
import { clearInviteFromLocation } from "@/lib/ui/device-invite";
import { loginWithPasskey, registerWithPasskey, PasskeyError } from "@/lib/ui/passkey-client";
import { FingerprintIcon } from "./FingerprintIcon";

export function LoginForm({
  siteName,
  inviteToken = null,
  initialRegisterError = null,
}: {
  siteName: string;
  /** 一次性登记令牌；仅内存持有，不写入 storage。 */
  inviteToken?: string | null;
  /** 测试用：直接展示登记错误。 */
  initialRegisterError?: string | null;
}) {
  const router = useRouter();
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(
    initialRegisterError,
  );
  const [registerDone, setRegisterDone] = useState(false);
  const [invite, setInvite] = useState<string | null>(inviteToken);
  const [pending, startTransition] = useTransition();
  const [registerPending, startRegister] = useTransition();

  function onLogin() {
    setError(null);
    startTransition(async () => {
      try {
        await loginWithPasskey();
        router.replace("/");
        router.refresh();
      } catch (err) {
        if (err instanceof PasskeyError && err.status === 429) {
          setLocked(true);
          return;
        }
        if (err instanceof Error && err.name === "NotAllowedError") {
          setError("已取消通行密钥验证");
          return;
        }
        setError("登录失败，请重试");
      }
    });
  }

  function onRegister() {
    if (!invite) return;
    setRegisterError(null);
    startRegister(async () => {
      try {
        await registerWithPasskey(invite);
        setInvite(null);
        setRegisterDone(true);
        clearInviteFromLocation();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setRegisterError("已取消通行密钥注册");
          return;
        }
        setRegisterError(REGISTER_INVITE_ERROR);
      }
    });
  }

  return (
    <div className={"qj-login"}>
      <div className={"qj-loginBox"}>
        <h1 className={"qj-loginBrand"}>
          <NopaisehWordmarkFull className="qj-wordmarkFull" title="nopaiseh" />
          <span className="qj-visuallyHidden">{siteName || "nopaiseh"}</span>
        </h1>
        {locked ? (
          <p className={"qj-lockMsg"} role="status">
            {LOCKOUT_MESSAGE}
          </p>
        ) : (
          <>
            <button
              type="button"
              className={"qj-passkeyBtn"}
              onClick={onLogin}
              disabled={pending}
              aria-label="使用通行密钥登录"
            >
              <FingerprintIcon />
              {pending ? "验证中…" : "使用通行密钥登录"}
            </button>
            {error ? (
              <p className={"qj-loginError"} role="alert">
                {error}
              </p>
            ) : null}

            {invite ? (
              <div className={"qj-loginRegister"}>
                <button
                  type="button"
                  className={"qj-registerBtn"}
                  onClick={onRegister}
                  disabled={registerPending}
                  aria-label="注册新通行密钥"
                >
                  <FingerprintIcon />
                  {registerPending ? "注册中…" : "注册新通行密钥"}
                </button>
                {registerError ? (
                  <p className={"qj-loginError"} role="alert">
                    {registerError}
                  </p>
                ) : null}
              </div>
            ) : null}

            {registerDone ? (
              <p className={"qj-loginSuccess"} role="status">
                {REGISTER_INVITE_SUCCESS}
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
