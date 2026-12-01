"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import {
  createAgentWithPasskey,
  PasskeyError,
} from "@/lib/ui/passkey-client";
import { FingerprintIcon } from "./FingerprintIcon";

export function CreateAgentForm({
  collapsible = false,
}: {
  collapsible?: boolean;
}) {
  const router = useRouter();
  const slugId = useId();
  const nameId = useId();
  const areaId = useId();
  const botId = useId();
  const panelId = useId();

  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [bot, setBot] = useState("");
  const [open, setOpen] = useState(!collapsible);

  function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        await createAgentWithPasskey({
          slug: slug.trim(),
          name: name.trim(),
          area: area.trim(),
          botId: bot.trim() ? bot.trim() : null,
        });
        setSlug("");
        setName("");
        setArea("");
        setBot("");
        router.refresh();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setError("已取消通行密钥验证");
          return;
        }
        if (err instanceof PasskeyError && err.status === 409) {
          const msg = err.message || "";
          if (msg.includes("bot_id")) {
            setError("该 Bot ID 已被占用");
            return;
          }
          if (msg.includes("slug")) {
            setError("slug 已存在");
            return;
          }
          setError(msg || "冲突，请重试");
          return;
        }
        setError("新增失败，请重试");
      }
    });
  }

  return (
    <section className={"qj-createAgent"}>
      {collapsible ? (
        <button
          type="button"
          className={"qj-createAgentToggle"}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          <span>{open ? "收起新增专员" : "新增专员"}</span>
          <span aria-hidden="true">{open ? "−" : "+"}</span>
        </button>
      ) : (
        <div className={"qj-pageTitleRow"}>
          <h2>新增专员</h2>
        </div>
      )}

      {open ? (
        <div id={panelId} className={"qj-createAgentPanel"}>
          <p className={"qj-listHint"}>新增专员需重新验证通行密钥。</p>
          {error ? (
            <p className={`${"qj-banner"} ${"qj-bannerError"}`} role="alert">
              {error}
            </p>
          ) : null}
          <form className={"qj-form"} onSubmit={onCreate}>
            <div className={"qj-field"}>
              <label htmlFor={slugId} className={"qj-label"}>
                slug（小写 kebab-case）
              </label>
              <input
                id={slugId}
                className={"qj-input"}
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
                minLength={2}
                maxLength={64}
                required
                disabled={pending}
              />
            </div>
            <div className={"qj-field"}>
              <label htmlFor={nameId} className={"qj-label"}>
                名称
              </label>
              <input
                id={nameId}
                className={"qj-input"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                required
                disabled={pending}
              />
            </div>
            <div className={"qj-field"}>
              <label htmlFor={areaId} className={"qj-label"}>
                领域 / 角色
              </label>
              <input
                id={areaId}
                className={"qj-input"}
                value={area}
                onChange={(e) => setArea(e.target.value)}
                maxLength={100}
                disabled={pending}
              />
            </div>
            <div className={"qj-field"}>
              <label htmlFor={botId} className={"qj-label"}>
                bot_id（可选）
              </label>
              <input
                id={botId}
                className={"qj-input"}
                value={bot}
                onChange={(e) => setBot(e.target.value)}
                maxLength={128}
                disabled={pending}
              />
            </div>
            <button type="submit" className={"qj-btn"} disabled={pending}>
              <span className={"qj-btnRow"}>
                <FingerprintIcon />
                新增专员
              </span>
              <span className={"qj-btnHint"}>需通行密钥确认</span>
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
