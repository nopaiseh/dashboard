/**
 * FAKE subscription dashboard fixtures only.
 * No real amounts, cards, emails, or account names.
 */

export const SUB_FAKE_AS_OF = "截至 2027-04-01";

export const SUB_FAKE_CONCLUSION = {
  // next30 SGD notes: 12.40 + 12.40 + 24.20 + 6.29 = 55.29 (as-of 2027-04-01 → 05-01)
  title: "在役 6 项，每月折合 S$86.40，未来 30 天将扣 S$55.29",
  text: "云与开发类占月费六成；两项标记待审。",
};

export const SUB_FAKE_TOTAL_MONTH = {
  title: "月费合计",
  value: 86.4,
  label: SUB_FAKE_AS_OF,
  unit: "S$" as const,
  delta_mom: 4.2,
};

export const SUB_FAKE_TOTAL_YEAR = {
  title: "年化合计",
  value: 1036.8,
  label: SUB_FAKE_AS_OF,
  unit: "S$" as const,
};

export const SUB_FAKE_NEXT30 = [
  {
    service: "FAKE Cloud Backup",
    amount: 12.4,
    currency: "SGD" as const,
    monthly_sgd: 12.4,
    date: "2027-04-08",
    remind_on: "2027-04-05",
    pay: "card_hsbc" as const,
  },
  {
    service: "FAKE Media Plus",
    amount: 68,
    currency: "CNY" as const,
    monthly_sgd: 12.4,
    date: "2027-04-12",
    remind_on: "2027-04-09",
    pay: "card_other" as const,
  },
  {
    service: "FAKE Dev Seats",
    amount: 18,
    currency: "USD" as const,
    monthly_sgd: 24.2,
    date: "2027-04-20",
    remind_on: "2027-04-17",
    pay: "card_hsbc" as const,
  },
  {
    service: "FAKE VPN Lite",
    amount: 6.29,
    currency: "SGD" as const,
    monthly_sgd: 6.29,
    date: "2027-04-28",
    remind_on: "2027-04-25",
    pay: "card_other" as const,
  },
];

export const SUB_FAKE_ALL = [
  {
    service: "FAKE Dev Seats",
    category: "dev" as const,
    amount: 18,
    currency: "USD" as const,
    cycle: "monthly" as const,
    monthly_sgd: 24.2,
    next_renewal: "2027-04-20",
    pay: "card_hsbc" as const,
    auto_renew: true,
    flag: "none" as const,
  },
  {
    service: "FAKE Cloud Backup",
    category: "cloud" as const,
    amount: 12.4,
    currency: "SGD" as const,
    cycle: "monthly" as const,
    monthly_sgd: 12.4,
    next_renewal: "2027-04-08",
    pay: "card_hsbc" as const,
    auto_renew: true,
    flag: "none" as const,
  },
  {
    service: "FAKE Media Plus",
    category: "media" as const,
    amount: 68,
    currency: "CNY" as const,
    cycle: "monthly" as const,
    monthly_sgd: 12.4,
    next_renewal: "2027-04-12",
    pay: "card_other" as const,
    auto_renew: true,
    flag: "review" as const,
  },
  {
    service: "FAKE Domain Keep",
    category: "domain" as const,
    amount: 14.5,
    currency: "SGD" as const,
    cycle: "yearly" as const,
    monthly_sgd: 1.21,
    next_renewal: "2027-11-01",
    pay: "unknown" as const,
    auto_renew: false,
    flag: "unused" as const,
  },
  {
    service: "FAKE Sport Pass",
    category: "sport" as const,
    amount: 29.9,
    currency: "SGD" as const,
    cycle: "monthly" as const,
    monthly_sgd: 29.9,
    next_renewal: "2027-05-02",
    pay: "card_hsbc" as const,
    auto_renew: true,
    flag: "duplicate" as const,
  },
  {
    service: "FAKE VPN Lite",
    category: "vpn" as const,
    amount: 6.29,
    currency: "SGD" as const,
    cycle: "monthly" as const,
    monthly_sgd: 6.29,
    next_renewal: "2027-04-28",
    pay: "card_other" as const,
    auto_renew: true,
    flag: "none" as const,
  },
];

export const SUB_FAKE_BY_CATEGORY = [
  { t: "dev" as const, v: 24.2 },
  { t: "sport" as const, v: 29.9 },
  { t: "cloud" as const, v: 12.4 },
  { t: "media" as const, v: 12.4 },
  { t: "vpn" as const, v: 6.29 },
  { t: "domain" as const, v: 1.21 },
];

export const SUB_FAKE_BY_CARD = [
  { pay: "card_hsbc" as const, monthly_sgd: 66.5, count: 3 },
  { pay: "card_other" as const, monthly_sgd: 18.69, count: 2 },
  { pay: "unknown" as const, monthly_sgd: 1.21, count: 1 },
];

export const SUB_FAKE_REVIEW = [
  {
    service: "FAKE Sport Pass",
    reason: "duplicate" as const,
    note: "与 FAKE Gym 套餐功能重叠（示意）",
  },
  {
    service: "FAKE Domain Keep",
    reason: "unused" as const,
    note: "近一年无解析变更（示意）",
  },
  {
    service: "FAKE Media Plus",
    reason: "price_rise" as const,
    note: "示意：月费上调后待确认是否续订",
  },
];

export const SUB_FAKE_TODOS = [
  {
    title: "核对重复运动订阅",
    sub: "示意：确认是否取消其中一项",
    due: "2027-04-10",
    overdue: false,
  },
  {
    title: "确认闲置域名",
    sub: "示意：到期前决定是否续费",
    due: "2027-04-15",
    info: true,
  },
];

export const SUB_FAKE_ASSUMPTIONS = [
  "金额与折合 S$ 均由专员预计算写入；页面不做汇率换算。",
  "年化 = 月费合计 × 12（示意口径）。",
  "支付方式仅枚举（汇丰卡 / 其他卡 / 未明），不含卡号或尾号。",
].join("\n");
