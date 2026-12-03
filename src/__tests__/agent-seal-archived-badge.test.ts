import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentDetailBanner } from "@/components/qingjian/AgentDetailBanner";
import { AgentSealAvatar } from "@/components/qingjian/AgentSealAvatar";
import { AgentSealCard } from "@/components/qingjian/AgentSealCard";
import { EventTimeline } from "@/components/qingjian/EventTimeline";
import { ItemList } from "@/components/qingjian/ItemList";
import type { ItemWithMeta } from "@/lib/read";
import type { SisterCard } from "@/lib/read/data";

describe("AgentSealAvatar badge", () => {
  it("omits badge when sort_order <= 8", () => {
    const html = renderToStaticMarkup(
      createElement(AgentSealAvatar, { name: "清辞", sortOrder: 8 }),
    );
    expect(html).toContain("qj-sealAvatarWrap");
    expect(html).not.toContain("qj-sealBadge");
  });

  it("shows number badge for sort_order > 8", () => {
    const html = renderToStaticMarkup(
      createElement(AgentSealAvatar, { name: "清辞", sortOrder: 9 }),
    );
    expect(html).toContain("qj-sealBadge");
    expect(html).toContain('data-badge="9"');
    expect(html).toContain('aria-label="第 9 位"');
  });
});

describe("archived seal styling hooks", () => {
  it("AgentDetailBanner sets data-state=archived and 已归档 chip", () => {
    const html = renderToStaticMarkup(
      createElement(AgentDetailBanner, {
        agent: {
          id: "a1",
          name: "江澄漪",
          area: "行程",
          slug: "chengyi",
          bot_id: null,
          archived_at: "2026-12-01T00:00:00.000Z",
          sort_order: 3,
        },
      }),
    );
    expect(html).toContain('data-state="archived"');
    expect(html).toContain("已归档");
    expect(html).toContain('data-accent="3"');
  });

  it("AgentSealCard keeps data-accent slot and marks archived", () => {
    const card: SisterCard = {
      agent: {
        id: "a9",
        slug: "slot-nine",
        name: "第九",
        area: "测试",
        bot_id: null,
        created_at: "2026-01-01T00:00:00.000Z",
        archived_at: "2026-12-01T00:00:00.000Z",
        sort_order: 9,
      },
      summary: "无未处理",
      openCount: 0,
      pendingCount: 0,
      writableDashboardCount: 0,
      activeTokenCount: 0,
    };
    const html = renderToStaticMarkup(createElement(AgentSealCard, { card }));
    expect(html).toContain('data-accent="1"'); // ((9-1)%8)+1
    expect(html).toContain('data-state="archived"');
    expect(html).toContain('data-badge="9"');
    expect(html).toContain("已归档");
  });
});

describe("archived agent display markers", () => {
  it("ItemList shows 已归档 for agent_archived items", () => {
    const item = {
      id: "item-1",
      kind: "todo",
      agent_id: "arch-1",
      project: "p",
      title: "事项",
      body: "",
      options: [],
      due_at: null,
      source_url: null,
      status: "open",
      content_hash: "h",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      last_activity_at: "2026-01-01T00:00:00.000Z",
      result_read_at: null,
      agent_name: "江澄漪",
      agent_area: "行程",
      agent_archived: true,
      invalidated_approval: false,
      result_read: null,
    } satisfies ItemWithMeta;
    const html = renderToStaticMarkup(
      createElement(ItemList, { items: [item] }),
    );
    expect(html).toContain("江澄漪");
    expect(html).toContain("已归档");
  });

  it("EventTimeline resolves archived agents with 已归档 marker", () => {
    const html = renderToStaticMarkup(
      createElement(EventTimeline, {
        events: [
          {
            id: "ev-1",
            item_id: "item-1",
            actor_type: "agent",
            agent_id: "arch-1",
            action: "create",
            option_key: null,
            reply_text: null,
            verified_at: null,
            content_hash: null,
            created_at: "2026-01-01T00:00:00.000Z",
          },
        ],
        agentById: new Map([
          ["arch-1", { name: "江澄漪", archived: true }],
        ]),
        optionLabelByKey: new Map(),
      }),
    );
    expect(html).toContain("江澄漪");
    expect(html).toContain("已归档");
  });
});
