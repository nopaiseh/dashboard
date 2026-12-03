"use client";

import { useState } from "react";
import { agentAccentSlot } from "@/lib/agent-role-style";
import { AgentSealAvatar } from "./AgentSealAvatar";

export function AgentDetailBanner({
  agent,
}: {
  agent: {
    id: string;
    name: string;
    area: string;
    slug: string;
    bot_id: string | null;
    archived_at: string | null;
    sort_order: number | null;
  };
}) {
  const accent = agentAccentSlot(agent.sort_order, agent.id);
  const archived = agent.archived_at != null;
  const bot = agent.bot_id ?? "";
  const truncated =
    bot.length > 12 ? `${bot.slice(0, 8)}…${bot.slice(-4)}` : bot || "—";
  const [copyStatus, setCopyStatus] = useState("");

  async function copyBot() {
    if (!agent.bot_id) return;
    try {
      await navigator.clipboard.writeText(agent.bot_id);
      setCopyStatus("已复制 bot_id");
    } catch {
      setCopyStatus("复制失败");
    }
  }

  return (
    <header
      className={"qj-agentBanner"}
      data-accent={accent}
      data-state={archived ? "archived" : undefined}
    >
      <AgentSealAvatar
        name={agent.name}
        sortOrder={agent.sort_order}
        large
      />
      <div className={"qj-agentBannerText"}>
        <h1 className={"qj-agentBannerName"}>{agent.name}</h1>
        <p className={"qj-agentBannerRole"}>{agent.area || "未设领域"}</p>
        <p className={"qj-agentBannerMeta"}>
          <span>{agent.slug}</span>
          {archived ? (
            <span className={"qj-chip qj-chipWarn"}>已归档</span>
          ) : null}
        </p>
        <p className={"qj-agentBannerBot"}>
          <span className={"qj-lbl"}>bot</span>
          <code title={agent.bot_id ?? undefined}>{truncated}</code>
          {agent.bot_id ? (
            <button
              type="button"
              className={`${"qj-btn"} ${"qj-btnGhost"} ${"qj-btnCompact"} ${"qj-btnNowrap"}`}
              onClick={() => void copyBot()}
            >
              <span className={"qj-btnRow"}>复制</span>
            </button>
          ) : null}
        </p>
        <p className={"qj-visuallyHidden"} aria-live="polite">
          {copyStatus}
        </p>
      </div>
    </header>
  );
}
