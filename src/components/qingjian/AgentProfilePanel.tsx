"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import {
  PasskeyError,
  patchAgentBotIdWithPasskey,
  patchAgentProfileMeta,
  setAgentArchivedWithPasskey,
} from "@/lib/ui/passkey-client";
import { FingerprintIcon } from "./FingerprintIcon";

export function AgentProfilePanel({
  agent,
}: {
  agent: {
    id: string;
    slug: string;
    name: string;
    area: string;
    bot_id: string | null;
    archived_at: string | null;
  };
}) {
  const router = useRouter();
  const nameId = useId();
  const areaId = useId();
  const botFieldId = useId();

  const [name, setName] = useState(agent.name);
  const [area, setArea] = useState(agent.area);
  const [botId, setBotId] = useState(agent.bot_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function refresh() {
    router.refresh();
  }

  function onSaveMeta(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    startTransition(async () => {
      try {
        await patchAgentProfileMeta({
          agentId: agent.id,
          name: name.trim(),
          area: area.trim(),
        });
        setOkMsg("资料已保存");
        refresh();
      } catch (err) {
        if (err instanceof PasskeyError) {
          setError(err.message || "保存失败");
          return;
        }
        setError("保存失败，请重试");
      }
    });
  }

  function onSaveBot() {
    setError(null);
    setOkMsg(null);
    startTransition(async () => {
      try {
        await patchAgentBotIdWithPasskey({
          agentId: agent.id,
          botId: botId.trim() ? botId.trim() : null,
        });
        setOkMsg("bot_id 已更新");
        refresh();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setError("已取消通行密钥验证");
          return;
        }
        if (err instanceof PasskeyError) {
          setError(err.message || "更新 bot_id 失败");
          return;
        }
        setError("更新 bot_id 失败，请重试");
      }
    });
  }

  function onToggleArchive() {
    setError(null);
    setOkMsg(null);
    const next = agent.archived_at == null;
    startTransition(async () => {
      try {
        await setAgentArchivedWithPasskey({
          agentId: agent.id,
          archived: next,
        });
        setOkMsg(next ? "已归档专员" : "已恢复专员");
        refresh();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setError("已取消通行密钥验证");
          return;
        }
        if (err instanceof PasskeyError) {
          setError(err.message || "归档操作失败");
          return;
        }
        setError("归档操作失败，请重试");
      }
    });
  }

  return (
    <section className={"qj-agentProfile"} aria-labelledby="agent-profile-title">
      <h2 id="agent-profile-title" className={"qj-agentProfileTitle"}>
        专员资料
      </h2>
      {error ? (
        <p className={`${"qj-banner"} ${"qj-bannerError"}`} role="alert">
          {error}
        </p>
      ) : null}
      {okMsg ? (
        <p className={"qj-copyStatus"} role="status">
          {okMsg}
        </p>
      ) : null}

      <form className={"qj-form qj-agentProfileForm"} onSubmit={onSaveMeta}>
        <div className={"qj-field"}>
          <label htmlFor={nameId} className={"qj-label"}>
            名称
          </label>
          <input
            id={nameId}
            className={"qj-input"}
            value={name}
            maxLength={100}
            required
            disabled={pending}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className={"qj-field"}>
          <label htmlFor={areaId} className={"qj-label"}>
            角色 / 领域
          </label>
          <input
            id={areaId}
            className={"qj-input"}
            value={area}
            maxLength={100}
            disabled={pending}
            onChange={(e) => setArea(e.target.value)}
          />
        </div>
        <div className={"qj-field"}>
          <span className={"qj-label"}>slug（只读）</span>
          <input
            className={"qj-input"}
            value={agent.slug}
            readOnly
            disabled
            aria-readonly="true"
          />
        </div>
        <div className={"qj-actions"}>
          <button type="submit" className={"qj-btn"} disabled={pending}>
            <span className={"qj-btnRow"}>保存名称与角色</span>
          </button>
        </div>
      </form>

      <div className={"qj-agentProfileGated"}>
        <div className={"qj-field"}>
          <label htmlFor={botFieldId} className={"qj-label"}>
            bot_id（需通行密钥）
          </label>
          <input
            id={botFieldId}
            className={"qj-input"}
            value={botId}
            maxLength={128}
            disabled={pending}
            onChange={(e) => setBotId(e.target.value)}
            placeholder="可留空清除"
          />
        </div>
        <div className={"qj-actions qj-actionsWrap"}>
          <button
            type="button"
            className={"qj-btn"}
            disabled={pending}
            onClick={onSaveBot}
          >
            <span className={"qj-btnRow"}>
              <FingerprintIcon />
              保存 bot_id
            </span>
            <span className={"qj-btnHint"}>需通行密钥确认</span>
          </button>
          <button
            type="button"
            className={
              agent.archived_at
                ? "qj-btn"
                : `${"qj-btn"} ${"qj-btnDanger"}`
            }
            disabled={pending}
            onClick={onToggleArchive}
          >
            <span className={"qj-btnRow"}>
              <FingerprintIcon />
              {agent.archived_at ? "取消归档" : "归档专员"}
            </span>
            <span className={"qj-btnHint"}>需通行密钥确认</span>
          </button>
        </div>
        <p className={"qj-listHint"}>
          归档不会删除历史事项；会吊销该专员全部有效令牌，并拒绝后续鉴权。
        </p>
      </div>
    </section>
  );
}
