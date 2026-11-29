/**
 * 旅行看板前端：格式化 + 解析 + 九页签渲染（FAKE 夹具）。
 * 禁止真实姓名 / 航班号 / 订票号 / 地址。
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardView } from "@/components/qingjian/DashboardView";
import { TravelBudget } from "@/components/qingjian/dashboard/TravelBudget";
import { TravelCandidates } from "@/components/qingjian/dashboard/TravelCandidates";
import { TravelDocuments } from "@/components/qingjian/dashboard/TravelDocuments";
import { TravelItinerary } from "@/components/qingjian/dashboard/TravelItinerary";
import { TravelOverview } from "@/components/qingjian/dashboard/TravelOverview";
import { TravelPackingEmergency } from "@/components/qingjian/dashboard/TravelPackingEmergency";
import { TravelSection } from "@/components/qingjian/dashboard/TravelSection";
import { TravelStays } from "@/components/qingjian/dashboard/TravelStays";
import { TravelTodos } from "@/components/qingjian/dashboard/TravelTodos";
import { TravelTransport } from "@/components/qingjian/dashboard/TravelTransport";
import { buildSampleTravelDashboard } from "@/components/qingjian/dashboard/fixtures/buildSampleTravelBlocks";
import {
  TRAVEL_FAKE_BUDGET,
  TRAVEL_FAKE_CANDIDATES,
  TRAVEL_FAKE_DOCUMENTS,
  TRAVEL_FAKE_ITINERARY,
  TRAVEL_FAKE_OVERVIEW,
  TRAVEL_FAKE_PACKING,
  TRAVEL_FAKE_STAYS,
  TRAVEL_FAKE_TODOS,
  TRAVEL_FAKE_TRANSPORT,
} from "@/components/qingjian/dashboard/fixtures/travelSampleData";
import {
  isTravelCategory,
} from "@/components/qingjian/dashboard/labels";
import { parseTravelModel } from "@/components/qingjian/dashboard/parseTravelModel";
import {
  formatTravelCountdown,
  formatTravelDateTime,
  formatTravelMoney,
  formatTravelRefTail,
  travelCountdownDays,
} from "@/components/qingjian/dashboard/travelFormat";
import type {
  DashboardBlockPublic,
  DashboardSectionPublic,
} from "@/lib/dashboard/types";

const FIXED_NOW = new Date("2026-11-28T00:00:00.000Z");

describe("travel display rules (travelFormat)", () => {
  it("formatTravelMoney uses Unicode minus and currency", () => {
    expect(formatTravelMoney(null, "S$")).toBe("暂无数据");
    expect(formatTravelMoney(0, "S$")).toBe("S$0");
    expect(formatTravelMoney(1200, "S$")).toBe("S$1,200");
    expect(formatTravelMoney(-50, "S$")).toBe("−S$50");
    expect(formatTravelMoney(95, "MYR")).toBe("95 MYR");
  });

  it("formatTravelRefTail only shows •••• + ≤2 chars", () => {
    expect(formatTravelRefTail("A1")).toBe("••••A1");
    expect(formatTravelRefTail("7K")).toBe("••••7K");
    expect(formatTravelRefTail("")).toBeNull();
    expect(formatTravelRefTail(undefined)).toBeNull();
    expect(formatTravelRefTail("ABCD")).toBeNull();
  });

  it("countdown is derived from start_date", () => {
    expect(travelCountdownDays("2026-11-28", FIXED_NOW)).toBe(0);
    expect(travelCountdownDays("2026-11-30", FIXED_NOW)).toBe(2);
    expect(travelCountdownDays("2026-11-20", FIXED_NOW)).toBe(-8);
    expect(formatTravelCountdown(2)).toBe("还有 2 天出发");
    expect(formatTravelCountdown(0)).toBe("今天出发");
    expect(formatTravelCountdown(-3)).toBe("已出发 3 天");
  });

  it("formats ISO+IANA in local timezone", () => {
    const text = formatTravelDateTime(
      "2027-03-12T09:15+08:00",
      "Asia/Singapore",
    );
    expect(text).toContain("09:15");
    expect(text.length).toBeGreaterThan(5);
  });
});

describe("parseTravelModel", () => {
  it("groups trip-scoped blocks and parses all 9 slots", () => {
    const dash = buildSampleTravelDashboard();
    const model = parseTravelModel(dash.sections[0]!);
    expect(model.trips.length).toBeGreaterThanOrEqual(2);
    const demo = model.trips.find((t) => t.id === "demo");
    expect(demo).toBeTruthy();
    expect(demo!.label).toContain("FAKE");
    expect(demo!.slots.overview?.kind).toBe("parsed");
    expect(demo!.slots.transport?.kind).toBe("parsed");
    expect(demo!.slots.stays?.kind).toBe("parsed");
    expect(demo!.slots.itinerary?.kind).toBe("parsed");
    expect(demo!.slots.documents?.kind).toBe("parsed");
    expect(demo!.slots.budget?.kind).toBe("parsed");
    expect(demo!.slots.todos?.kind).toBe("parsed");
    expect(demo!.slots.packing_emergency?.kind).toBe("parsed");
    expect(demo!.slots.candidates?.kind).toBe("parsed");
  });

  it("falls back to generic renderer for plain list payloads", () => {
    const section: DashboardSectionPublic = {
      id: "sec",
      category: "travel",
      sort_order: 0,
      agent_id: null,
      created_at: FIXED_NOW.toISOString(),
      updated_at: FIXED_NOW.toISOString(),
      blocks: [
        {
          id: "blk",
          section_id: "sec",
          block_type: "list",
          sort_order: 0,
          agent_id: null,
          created_at: FIXED_NOW.toISOString(),
          updated_at: FIXED_NOW.toISOString(),
          payload: {
            block_key: "travel_transport",
            title: "旧列表",
            items: ["甲", "乙"],
          },
        },
      ],
    };
    const model = parseTravelModel(section);
    expect(model.trips[0]?.slots.transport?.kind).toBe("fallback");
  });

  it("puts non-travel-key blocks into extras", () => {
    const section: DashboardSectionPublic = {
      id: "sec",
      category: "travel",
      sort_order: 0,
      agent_id: null,
      created_at: FIXED_NOW.toISOString(),
      updated_at: FIXED_NOW.toISOString(),
      blocks: [
        {
          id: "blk",
          section_id: "sec",
          block_type: "list",
          sort_order: 0,
          agent_id: null,
          created_at: FIXED_NOW.toISOString(),
          updated_at: FIXED_NOW.toISOString(),
          payload: { title: "杂项", items: ["一"] },
        } satisfies DashboardBlockPublic,
      ],
    };
    const model = parseTravelModel(section);
    expect(model.trips).toHaveLength(0);
    expect(model.extras).toHaveLength(1);
  });
});

describe("travel slot renderers (FAKE)", () => {
  it("TravelOverview shows destinations, countdown, statuses", () => {
    const html = renderToStaticMarkup(
      createElement(TravelOverview, {
        data: {
          ...TRAVEL_FAKE_OVERVIEW,
          statuses: [...TRAVEL_FAKE_OVERVIEW.statuses],
          destinations: [...TRAVEL_FAKE_OVERVIEW.destinations],
          companions: [...TRAVEL_FAKE_OVERVIEW.companions],
        },
        now: FIXED_NOW,
      }),
    );
    expect(html).toContain("示例市");
    expect(html).toContain("还有");
    expect(html).toContain("已订");
    expect(html).toContain("待订");
    expect(html).toContain("同行甲");
  });

  it("TravelTransport shows legs, tz times, and masked ref_tail", () => {
    const html = renderToStaticMarkup(
      createElement(TravelTransport, {
        data: {
          title: TRAVEL_FAKE_TRANSPORT.title,
          legs: TRAVEL_FAKE_TRANSPORT.legs.map((l) => ({ ...l })),
        },
      }),
    );
    expect(html).toContain("XX100");
    expect(html).toContain("••••A1");
    expect(html).not.toContain("booking_ref");
    expect(html).toContain("航班");
    expect(html).toContain("火车");
  });

  it("TravelStays shows address and free cancellation", () => {
    const html = renderToStaticMarkup(
      createElement(TravelStays, {
        data: {
          title: TRAVEL_FAKE_STAYS.title,
          stays: TRAVEL_FAKE_STAYS.stays.map((s) => ({ ...s })),
        },
      }),
    );
    expect(html).toContain("示例旅舍");
    expect(html).toContain("示例路 100 号");
    expect(html).toContain("••••B2");
    expect(html).toContain("免费取消");
  });

  it("TravelItinerary renders per-day vertical timeline", () => {
    const html = renderToStaticMarkup(
      createElement(TravelItinerary, {
        data: {
          title: TRAVEL_FAKE_ITINERARY.title,
          days: TRAVEL_FAKE_ITINERARY.days.map((d) => ({
            ...d,
            items: d.items.map((it) => ({ ...it })),
          })),
        },
      }),
    );
    expect(html).toContain("k-travelTimeline");
    expect(html).toContain("第 1 天");
    expect(html).toContain("示例公园");
    expect(html).toContain("景点");
    expect(html).toContain("餐饮");
  });

  it("TravelDocuments shows 已备/未备 without numbers", () => {
    const html = renderToStaticMarkup(
      createElement(TravelDocuments, {
        data: {
          title: TRAVEL_FAKE_DOCUMENTS.title,
          items: TRAVEL_FAKE_DOCUMENTS.items.map((it) => ({ ...it })),
        },
      }),
    );
    expect(html).toContain("已备");
    expect(html).toContain("未备");
    expect(html).toContain("护照");
    expect(html).not.toContain("E1234567");
  });

  it("TravelBudget formats currency amounts", () => {
    const html = renderToStaticMarkup(
      createElement(TravelBudget, {
        data: { ...TRAVEL_FAKE_BUDGET },
      }),
    );
    expect(html).toContain("S$1,200");
    expect(html).toContain("S$350");
    expect(html).toContain("人均");
  });

  it("TravelTodos shows done state and kinds", () => {
    const html = renderToStaticMarkup(
      createElement(TravelTodos, {
        data: {
          title: TRAVEL_FAKE_TODOS.title,
          items: TRAVEL_FAKE_TODOS.items.map((it) => ({ ...it })),
        },
      }),
    );
    expect(html).toContain("确认住宿");
    expect(html).toContain("预订");
    expect(html).toContain("值机");
    expect(html).toContain("done");
  });

  it("TravelPackingEmergency lists packing and phones as text", () => {
    const html = renderToStaticMarkup(
      createElement(TravelPackingEmergency, {
        data: {
          title: TRAVEL_FAKE_PACKING.title,
          packing: TRAVEL_FAKE_PACKING.packing.map((p) => ({ ...p })),
          emergency: TRAVEL_FAKE_PACKING.emergency.map((e) => ({ ...e })),
        },
      }),
    );
    expect(html).toContain("充电器");
    expect(html).toContain("+65 1234 5678");
    expect(html).not.toContain("href=");
  });

  it("TravelCandidates renders source/notes as plain text, never links", () => {
    const html = renderToStaticMarkup(
      createElement(TravelCandidates, {
        data: {
          title: TRAVEL_FAKE_CANDIDATES.title,
          flights: TRAVEL_FAKE_CANDIDATES.flights.map((f) => ({ ...f })),
          hotels: TRAVEL_FAKE_CANDIDATES.hotels.map((h) => ({ ...h })),
          note: TRAVEL_FAKE_CANDIDATES.note,
        },
      }),
    );
    expect(html).toContain("比价甲");
    expect(html).toContain("含托运行李示意");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
    expect(html).not.toContain("javascript:");
  });

  it("empty transport shows empty_text", () => {
    const html = renderToStaticMarkup(
      createElement(TravelTransport, {
        data: { legs: [], empty_text: "尚无交通" },
      }),
    );
    expect(html).toContain("尚无交通");
  });
});

describe("TravelSection layout", () => {
  it("isTravelCategory detects travel", () => {
    expect(isTravelCategory("travel")).toBe(true);
    expect(isTravelCategory("Travel")).toBe(true);
    expect(isTravelCategory("bank")).toBe(false);
  });

  it("renders sidebar trips and Chinese tab labels", () => {
    const model = parseTravelModel(buildSampleTravelDashboard().sections[0]!);
    const html = renderToStaticMarkup(
      createElement(TravelSection, {
        model,
        sampleMode: true,
        now: FIXED_NOW,
      }),
    );
    expect(html).toContain("旅行");
    expect(html).toContain("概览");
    expect(html).toContain("交通");
    expect(html).toContain("住宿");
    expect(html).toContain("每日行程");
    expect(html).toContain("证件");
    expect(html).toContain("预算");
    expect(html).toContain("待办");
    expect(html).toContain("行李与紧急");
    expect(html).toContain("候选");
    expect(html).toContain("k-travelSidebar");
    expect(html).toContain("示意数据 FAKE");
    expect(html).toContain("示例市");
  });

  it("DashboardView routes travel category to TravelSection", () => {
    const html = renderToStaticMarkup(
      createElement(DashboardView, {
        data: buildSampleTravelDashboard(),
        sampleMode: true,
      }),
    );
    expect(html).toContain("k-travel");
    expect(html).toContain("FAKE 周末短途");
    expect(html).toContain("示例市");
    expect(html).not.toContain("qj-dashSectionHead");
  });

  it("itinerary tab panel content available via initialTab", () => {
    const model = parseTravelModel(buildSampleTravelDashboard().sections[0]!);
    const html = renderToStaticMarkup(
      createElement(TravelSection, {
        model,
        initialTab: "itinerary",
        now: FIXED_NOW,
      }),
    );
    expect(html).toContain("k-travelTimeline");
    expect(html).toContain("示例公园");
  });
});
