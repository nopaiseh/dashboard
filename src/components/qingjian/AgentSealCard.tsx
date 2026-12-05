import Link from "next/link";
import { agentAgAttr } from "@/lib/agent-role-style";
import type { SisterCard } from "@/lib/read/data";
import { AgentSealAvatar } from "./AgentSealAvatar";

export function AgentSealCard({ card }: { card: SisterCard }) {
  const { agent } = card;
  const ag = agentAgAttr(agent.slug);

  return (
    <Link
      href={`/agents/${agent.id}`}
      className={"qj-sealCard"}
      data-ag={ag || undefined}
    >
      <span className={"qj-sealCardAccent"} aria-hidden="true" />
      <AgentSealAvatar name={agent.name} sortOrder={agent.sort_order} />
      <h3 className={"qj-sealName"}>{agent.name}</h3>
      <p className={"qj-sealRole"}>{agent.area || "未设领域"}</p>
      <p className={"qj-sealSlug"}>{agent.slug}</p>
      <dl className={"qj-sealStats"}>
        <div
          className={
            card.pendingCount > 0
              ? `${"qj-sealStat"} ${"qj-sealStatHot"}`
              : "qj-sealStat"
          }
        >
          <dt>待批</dt>
          <dd>{card.pendingCount}</dd>
        </div>
        <div className={"qj-sealStat"}>
          <dt>事项</dt>
          <dd>{card.openCount}</dd>
        </div>
        <div className={"qj-sealStat"}>
          <dt>看板</dt>
          <dd>{card.writableDashboardCount}</dd>
        </div>
        <div className={"qj-sealStat"}>
          <dt>令牌</dt>
          <dd>{card.activeTokenCount}</dd>
        </div>
      </dl>
    </Link>
  );
}
