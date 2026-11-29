/**
 * 仅夹具 / 测试 / 截图：编成 travel block_key 对齐的 blocks。
 * 生产代码不得引用本文件。全部为 FAKE。
 */
import type {
  DashboardBlockPublic,
  DashboardReadResult,
  DashboardSectionPublic,
} from "@/lib/dashboard/types";
import {
  TRAVEL_FAKE_BUDGET,
  TRAVEL_FAKE_CANDIDATES,
  TRAVEL_FAKE_DOCUMENTS,
  TRAVEL_FAKE_ITINERARY,
  TRAVEL_FAKE_OVERVIEW,
  TRAVEL_FAKE_OVERVIEW_B,
  TRAVEL_FAKE_PACKING,
  TRAVEL_FAKE_STAYS,
  TRAVEL_FAKE_TODOS,
  TRAVEL_FAKE_TRANSPORT,
} from "./travelSampleData";

const NOW = "2026-11-28T00:00:00.000Z";
const AGENT = "00000000-0000-4000-8000-0000000000t1";
const SEC = "sec-travel-fake";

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

/** FAKE：组装完整旅行分区（含双行程示意）。 */
export function buildSampleTravelBlocks(): DashboardBlockPublic[] {
  let order = 0;
  return [
    blk("travel-ov", "text", order++, { ...TRAVEL_FAKE_OVERVIEW }),
    blk("travel-tr", "list", order++, { ...TRAVEL_FAKE_TRANSPORT }),
    blk("travel-st", "list", order++, { ...TRAVEL_FAKE_STAYS }),
    blk("travel-it", "list", order++, { ...TRAVEL_FAKE_ITINERARY }),
    blk("travel-doc", "list", order++, { ...TRAVEL_FAKE_DOCUMENTS }),
    blk("travel-bg", "text", order++, { ...TRAVEL_FAKE_BUDGET }),
    blk("travel-td", "list", order++, { ...TRAVEL_FAKE_TODOS }),
    blk("travel-pk", "text", order++, { ...TRAVEL_FAKE_PACKING }),
    blk("travel-cd", "list", order++, { ...TRAVEL_FAKE_CANDIDATES }),
    blk("travel-ov-b", "text", order++, { ...TRAVEL_FAKE_OVERVIEW_B }),
  ];
}

export function buildSampleTravelSection(): DashboardSectionPublic {
  return {
    id: SEC,
    category: "travel",
    sort_order: 20,
    agent_id: AGENT,
    created_at: NOW,
    updated_at: NOW,
    blocks: buildSampleTravelBlocks(),
  };
}

export function buildSampleTravelDashboard(): DashboardReadResult {
  return {
    headline: "",
    sections: [buildSampleTravelSection()],
  };
}
