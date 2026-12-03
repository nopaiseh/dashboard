import { connection } from "next/server";
import { AppShell } from "@/components/qingjian/AppShell";
import { AgentSealCard } from "@/components/qingjian/AgentSealCard";
import {
  AGENTS_PAGE_TITLE_ID,
  ArchivedAgentsSheet,
} from "@/components/qingjian/ArchivedAgentsSheet";
import { CreateAgentForm } from "@/components/qingjian/CreateAgentForm";
import { listArchivedAgents, loadSisterCards } from "@/lib/read";
import { loadShellData, withUiReadGuard } from "@/lib/ui/page-helpers";

export const instant = false;

export default async function AgentsPage() {
  await connection();
  return withUiReadGuard(async () => {
    const [{ siteName, counts }, agents, archived] = await Promise.all([
      loadShellData(),
      loadSisterCards(),
      listArchivedAgents(),
    ]);

    return (
      <AppShell active="agents" counts={counts} siteName={siteName}>
        <div className={"qj-pageTitleRow"}>
          <h1 id={AGENTS_PAGE_TITLE_ID} tabIndex={-1}>
            专员
          </h1>
          <ArchivedAgentsSheet agents={archived} />
        </div>
        {agents.length === 0 ? (
          <p className={"qj-empty"}>暂无专员资料</p>
        ) : (
          <div className={"qj-agentsGrid qj-sealGrid"}>
            {agents.map((card) => (
              <AgentSealCard key={card.agent.id} card={card} />
            ))}
          </div>
        )}
        <CreateAgentForm collapsible />
      </AppShell>
    );
  });
}
