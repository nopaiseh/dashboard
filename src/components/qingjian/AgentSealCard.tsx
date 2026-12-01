import Link from "next/link";
import { agentAccentSlot, agentSealChar } from "@/lib/agent-role-style";
import type { SisterCard } from "@/lib/read/data";

export function AgentSealCard({ card }: { card: SisterCard }) {
  const { agent } = card;
  const seal = agentSealChar(agent.name);
  const accent = agentAccentSlot(agent.sort_order, agent.id);

  return (
    <Link
      href={`/agents/${agent.id}`}
      className={"qj-sealCard"}
      data-accent={accent}
    >
      <span className={"qj-sealCardAccent"} aria-hidden="true" />
      <span className={"qj-sealAvatar"} aria-hidden="true">
        {seal}
      </span>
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
