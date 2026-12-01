import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/qingjian/AppShell";
import { AgentDetailBanner } from "@/components/qingjian/AgentDetailBanner";
import { AgentDetailTabs } from "@/components/qingjian/AgentDetailTabs";
import { AgentProfilePanel } from "@/components/qingjian/AgentProfilePanel";
import { AgentTokensPanel } from "@/components/qingjian/AgentTokensPanel";
import { ItemList } from "@/components/qingjian/ItemList";
import { canonicalizeDashboardCategories } from "@/lib/dashboard/categories-hash";
import { listDashboardWriters } from "@/lib/dashboard/writers";
import { getAgentWithTokens } from "@/lib/owner-agent-tokens";
import { isValidUuid, loadItemsForAgent } from "@/lib/read";
import { getServiceClient } from "@/lib/supabase/server";
import { loadShellData, withUiReadGuard } from "@/lib/ui/page-helpers";

export const instant = false;

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function AgentDetailPage({ params }: PageProps) {
  await connection();
  const { id } = await params;
  if (!isValidUuid(id)) {
    notFound();
  }

  return withUiReadGuard(async () => {
    const supabase = getServiceClient();
    const [{ siteName, counts }, result, agentWithTokens, writers] =
      await Promise.all([
        loadShellData(),
        loadItemsForAgent(id),
        getAgentWithTokens(supabase, id),
        listDashboardWriters(supabase),
      ]);
    if (!result || !agentWithTokens) notFound();

    const writerCategories = canonicalizeDashboardCategories(
      writers.filter((w) => w.agent_id === id).map((w) => w.category),
    );

    return (
      <AppShell active="agents" counts={counts} siteName={siteName}>
        <AgentDetailBanner agent={agentWithTokens} />
        <Suspense fallback={<p className={"qj-listHint"}>加载中…</p>}>
          <AgentDetailTabs
            itemsPanel={
              <ItemList items={result.items} emptyText="这位专员暂无事项" />
            }
            tokensPanel={
              <div className={"qj-agentTokensTab"}>
                <AgentProfilePanel agent={agentWithTokens} />
                <AgentTokensPanel
                  initialAgents={[agentWithTokens]}
                  agentId={id}
                  writerCategories={writerCategories}
                />
              </div>
            }
          />
        </Suspense>
      </AppShell>
    );
  });
}
