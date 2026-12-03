/**
 * 仅夹具 / 测试 / 截图：编成 subscription block_key 对齐的 blocks。
 * 生产代码不得引用本文件。全部为 FAKE。
 */
import type {
  DashboardBlockPublic,
  DashboardReadResult,
  DashboardSectionPublic,
} from "@/lib/dashboard/types";
import {
  SUB_FAKE_ALL,
  SUB_FAKE_ASSUMPTIONS,
  SUB_FAKE_BY_CARD,
  SUB_FAKE_BY_CATEGORY,
  SUB_FAKE_CONCLUSION,
  SUB_FAKE_NEXT30,
  SUB_FAKE_REVIEW,
  SUB_FAKE_TODOS,
  SUB_FAKE_TOTAL_MONTH,
  SUB_FAKE_TOTAL_YEAR,
} from "./subscriptionSampleData";

const NOW = "2027-04-01T00:00:00.000Z";
const AGENT = "00000000-0000-4000-8000-0000000000b2";
const SEC = "sec-sub-fake";

function blk(
  id: string,
  block_type: DashboardBlockPublic["block_type"],
  sort_order: number,
  payload: Record<string, unknown>,
): DashboardBlockPublic {
  return {
    id,
    section_id: SEC,
    block_type,
    sort_order,
    payload,
    agent_id: AGENT,
    created_at: NOW,
    updated_at: NOW,
  };
}

export type SampleSubscriptionScenario =
  | "full"
  | "empty"
  | "with_flag"
  | "fx_note"
  | "no_next30";

/** FAKE：组装订阅分区 blocks（完整示意）。 */
export function buildSampleSubscriptionBlocks(
  scenario: SampleSubscriptionScenario = "full",
): DashboardBlockPublic[] {
  const blocks: DashboardBlockPublic[] = [];
  let order = 0;

  if (scenario === "empty") {
    blocks.push(
      blk("sub-conclusion", "text", order++, {
        block_key: "sub_conclusion",
        title: "暂无在役订阅",
        text: "",
        empty_text: "专员写入后会显示在役摘要。",
      }),
    );
    blocks.push(
      blk("sub-total-month", "metric", order++, {
        block_key: "sub_total_month",
        title: "月费合计",
        value: 0,
        label: "截至 —",
        unit: "S$",
        empty_text: "暂无月费合计",
      }),
    );
    blocks.push(
      blk("sub-total-year", "metric", order++, {
        block_key: "sub_total_year",
        title: "年化合计",
        value: 0,
        label: "截至 —",
        unit: "S$",
        empty_text: "暂无年化合计",
      }),
    );
    blocks.push(
      blk("sub-next30", "list", order++, {
        block_key: "sub_next30",
        title: "未来 30 天续费",
        items: [],
        empty_text: "未来 30 天无续费",
      }),
    );
    blocks.push(
      blk("sub-all", "list", order++, {
        block_key: "sub_all",
        title: "全部订阅",
        items: [],
        empty_text: "暂无订阅条目",
      }),
    );
    blocks.push(
      blk("sub-by-category", "chart_series", order++, {
        block_key: "sub_by_category",
        title: "按类别分布",
        series: [],
        empty_text: "暂无类别分布",
      }),
    );
    blocks.push(
      blk("sub-by-card", "list", order++, {
        block_key: "sub_by_card",
        title: "按支付方式",
        items: [],
        empty_text: "暂无支付方式合计",
      }),
    );
    blocks.push(
      blk("sub-review", "list", order++, {
        block_key: "sub_review",
        title: "复核建议",
        items: [],
        empty_text: "暂无复核建议",
      }),
    );
    blocks.push(
      blk("sub-todos", "list", order++, {
        block_key: "sub_todos",
        title: "待办",
        items: [],
        empty_text: "暂无待办",
      }),
    );
    blocks.push(
      blk("sub-assumptions", "text", order++, {
        block_key: "sub_assumptions",
        title: "估算说明",
        text: "",
        empty_text: "暂无估算说明",
      }),
    );
    return blocks;
  }

  blocks.push(
    blk("sub-conclusion", "text", order++, {
      block_key: "sub_conclusion",
      title: SUB_FAKE_CONCLUSION.title,
      text: SUB_FAKE_CONCLUSION.text,
    }),
  );

  blocks.push(
    blk("sub-total-month", "metric", order++, {
      block_key: "sub_total_month",
      ...SUB_FAKE_TOTAL_MONTH,
    }),
  );

  blocks.push(
    blk("sub-total-year", "metric", order++, {
      block_key: "sub_total_year",
      ...SUB_FAKE_TOTAL_YEAR,
    }),
  );

  const next30Items =
    scenario === "no_next30"
      ? []
      : scenario === "fx_note"
        ? SUB_FAKE_NEXT30.filter((x) => x.currency !== "SGD")
        : SUB_FAKE_NEXT30;

  blocks.push(
    blk("sub-next30", "list", order++, {
      block_key: "sub_next30",
      title: "未来 30 天续费",
      items: next30Items.map((x) => JSON.stringify(x)),
      ...(scenario === "no_next30"
        ? { empty_text: "未来 30 天无续费" }
        : {}),
    }),
  );

  let allItems = SUB_FAKE_ALL;
  if (scenario === "with_flag") {
    allItems = SUB_FAKE_ALL.filter((x) => x.flag !== "none");
  } else if (scenario === "fx_note") {
    allItems = SUB_FAKE_ALL.filter((x) => x.currency !== "SGD");
  }

  blocks.push(
    blk("sub-all", "list", order++, {
      block_key: "sub_all",
      title: "全部订阅",
      items: allItems.map((x) => JSON.stringify(x)),
    }),
  );

  blocks.push(
    blk("sub-by-category", "chart_series", order++, {
      block_key: "sub_by_category",
      title: "按类别分布",
      series: SUB_FAKE_BY_CATEGORY,
    }),
  );

  blocks.push(
    blk("sub-by-card", "list", order++, {
      block_key: "sub_by_card",
      title: "按支付方式",
      items: SUB_FAKE_BY_CARD.map((x) => JSON.stringify(x)),
    }),
  );

  blocks.push(
    blk("sub-review", "list", order++, {
      block_key: "sub_review",
      title: "复核建议",
      items: SUB_FAKE_REVIEW.map((x) => JSON.stringify(x)),
    }),
  );

  blocks.push(
    blk("sub-todos", "list", order++, {
      block_key: "sub_todos",
      title: "待办",
      items: SUB_FAKE_TODOS.map((x) => JSON.stringify(x)),
    }),
  );

  blocks.push(
    blk("sub-assumptions", "text", order++, {
      block_key: "sub_assumptions",
      title: "估算说明",
      text: SUB_FAKE_ASSUMPTIONS,
    }),
  );

  return blocks;
}

export function buildSampleSubscriptionSection(
  scenario: SampleSubscriptionScenario = "full",
): DashboardSectionPublic {
  return {
    id: SEC,
    category: "subscription",
    sort_order: 3,
    agent_id: AGENT,
    created_at: NOW,
    updated_at: NOW,
    blocks: buildSampleSubscriptionBlocks(scenario),
  };
}

/** FAKE 订阅详情页数据（仅 subscription 分区）。 */
export function buildSampleSubscriptionDashboard(
  scenario: SampleSubscriptionScenario = "full",
): DashboardReadResult {
  return {
    headline: "",
    sections: [buildSampleSubscriptionSection(scenario)],
  };
}
