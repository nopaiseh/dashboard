import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentSealAvatar } from "@/components/qingjian/AgentSealAvatar";
import { AgentSealCard } from "@/components/qingjian/AgentSealCard";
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

describe("AgentSealCard sort_order > 8", () => {
  it("keeps data-accent slot and shows badge", () => {
    const card: SisterCard = {
      agent: {
        id: "a9",
        slug: "slot-nine",
        name: "第九",
        area: "测试",
        bot_id: null,
        created_at: "2026-01-01T00:00:00.000Z",
        archived_at: null,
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
    expect(html).not.toContain("data-state");
    expect(html).toContain('data-badge="9"');
    expect(html).toContain('aria-label="第 9 位"');
  });
});
