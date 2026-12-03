/**
 * 订阅看板前端：解析 + 方案 A 渲染（FAKE 夹具）。
 * 四个场景：empty / with_flag / fx_note (CNY/USD) / no_next30。
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardView } from "@/components/qingjian/DashboardView";
import { SubscriptionSection } from "@/components/qingjian/dashboard/SubscriptionSection";
import {
  buildSampleSubscriptionDashboard,
  buildSampleSubscriptionSection,
} from "@/components/qingjian/dashboard/fixtures/buildSampleSubscriptionBlocks";
import {
  formatSubAmountWithSgdNote,
  formatSubMoney,
  formatSubSgd,
  SUB_EMPTY,
} from "@/components/qingjian/dashboard/subscriptionFormat";
import {
  categoryLabel,
  isSubscriptionCategory,
} from "@/components/qingjian/dashboard/labels";
import {
  parseSubscriptionModel,
  subscriptionParserCoveredBlockKeys,
} from "@/components/qingjian/dashboard/parseSubscriptionModel";
import { SUBSCRIPTION_BLOCK_KEYS } from "@/lib/subscription-block-keys";

describe("subscription labels", () => {
  it("maps subscription → 订阅 and detects category", () => {
    expect(categoryLabel("subscription")).toBe("订阅");
    expect(isSubscriptionCategory("Subscription")).toBe(true);
    expect(isSubscriptionCategory("bank")).toBe(false);
  });
});

describe("subscription format helpers", () => {
  it("formats SGD / CNY / USD and SGD notes", () => {
    expect(formatSubSgd(0)).toBe("S$0.00");
    expect(formatSubMoney(68, "CNY")).toBe("¥68.00");
    expect(formatSubMoney(18, "USD")).toBe("$18.00");
    expect(formatSubAmountWithSgdNote(68, "CNY", 12.4)).toBe(
      "¥68.00（约 S$12.40）",
    );
    expect(formatSubAmountWithSgdNote(12.4, "SGD", 12.4)).toBe("S$12.40");
    expect(formatSubMoney(null)).toBe(SUB_EMPTY);
  });
});

describe("parseSubscriptionModel", () => {
  it("covers all whitelist keys", () => {
    expect(subscriptionParserCoveredBlockKeys()).toEqual([
      ...SUBSCRIPTION_BLOCK_KEYS,
    ]);
  });

  it("parses full FAKE fixture", () => {
    const model = parseSubscriptionModel(buildSampleSubscriptionSection("full"));
    expect(model.conclusion?.title).toContain("在役");
    expect(model.totalMonth?.value).toBe(86.4);
    expect(model.totalYear?.value).toBe(1036.8);
    expect(model.next30?.items.length).toBeGreaterThan(0);
    expect(model.all?.items.length).toBeGreaterThan(0);
    expect(model.byCategory?.points.length).toBeGreaterThan(0);
    expect(model.byCard?.items.length).toBe(3);
    expect(model.review?.items.length).toBeGreaterThan(0);
    expect(model.todos?.items.length).toBeGreaterThan(0);
    expect(model.assumptions?.text).toContain("专员预计算");
    // Default all sort: monthly_sgd descending
    const monthly = model.all!.items.map((i) => i.monthlySgd);
    expect(monthly).toEqual([...monthly].sort((a, b) => b - a));
  });
});

describe("SubscriptionSection render scenarios (FAKE)", () => {
  it("empty state uses empty_text from payload", () => {
    const model = parseSubscriptionModel(
      buildSampleSubscriptionSection("empty"),
    );
    const html = renderToStaticMarkup(
      createElement(SubscriptionSection, { model, sampleMode: true }),
    );
    expect(html).toContain("未来 30 天无续费");
    expect(html).toContain("暂无订阅条目");
    expect(html).toContain("暂无类别分布");
    expect(html).toContain("示意数据 FAKE");
    // No hard-coded real amounts
    expect(html).not.toMatch(/\d{9,}/);
  });

  it("rows with a flag show text badge", () => {
    const model = parseSubscriptionModel(
      buildSampleSubscriptionSection("with_flag"),
    );
    const html = renderToStaticMarkup(
      createElement(SubscriptionSection, { model, sampleMode: true }),
    );
    expect(html).toContain("重复");
    expect(html).toContain("闲置");
    expect(html).toContain("待审");
    expect(html).toContain("FAKE Sport Pass");
  });

  it("CNY/USD rows show SGD side note", () => {
    const model = parseSubscriptionModel(
      buildSampleSubscriptionSection("fx_note"),
    );
    const html = renderToStaticMarkup(
      createElement(SubscriptionSection, { model, sampleMode: true }),
    );
    expect(html).toContain("¥68.00");
    expect(html).toContain("约 S$12.40");
    expect(html).toContain("$18.00");
    expect(html).toContain("约 S$24.20");
  });

  it("no renewals within 30 days shows empty_text", () => {
    const model = parseSubscriptionModel(
      buildSampleSubscriptionSection("no_next30"),
    );
    const html = renderToStaticMarkup(
      createElement(SubscriptionSection, { model, sampleMode: true }),
    );
    expect(html).toContain("未来 30 天无续费");
    expect(model.next30?.items).toEqual([]);
  });

  it("DashboardView routes subscription to SubscriptionSection (not BlockRenderer)", () => {
    const html = renderToStaticMarkup(
      createElement(DashboardView, {
        data: buildSampleSubscriptionDashboard("full"),
        sampleMode: true,
      }),
    );
    expect(html).toContain("k-sub");
    expect(html).toContain("订阅 · 结论");
    expect(html).toContain("汇丰卡");
    expect(html).toContain("其他卡");
    expect(html).toContain("未明");
    // Must not fall through to generic section heading alone
    expect(html).not.toContain("qj-dashBlocks");
  });

  it("exposes semantic headings and sortable controls", () => {
    const model = parseSubscriptionModel(buildSampleSubscriptionSection("full"));
    const html = renderToStaticMarkup(
      createElement(SubscriptionSection, { model, sampleMode: true }),
    );
    expect(html).toContain('id="sub-conclusion"');
    expect(html).toContain("<th");
    expect(html).toContain('scope="col"');
    expect(html).toContain('aria-pressed');
    expect(html).toContain("月费折合");
    expect(html).toContain("续费日");
  });

  it("next30 rows show remind_on and fixture totals stay consistent", () => {
    const section = buildSampleSubscriptionSection("full");
    const model = parseSubscriptionModel(section);
    expect(model.conclusion?.title).toContain("S$55.29");
    expect(model.next30?.items.map((i) => i.service)).toEqual([
      "FAKE Cloud Backup",
      "FAKE Media Plus",
      "FAKE Dev Seats",
      "FAKE VPN Lite",
    ]);
    const sum = model.next30!.items.reduce(
      (s, i) => s + (i.monthlySgd ?? (i.currency === "SGD" ? i.amount : 0)),
      0,
    );
    expect(Math.round(sum * 100) / 100).toBe(55.29);
    const html = renderToStaticMarkup(
      createElement(SubscriptionSection, { model, sampleMode: true }),
    );
    expect(html).toContain("提醒 2027-04-05");
    expect(html).toContain("提醒 2027-04-25");
  });
});
