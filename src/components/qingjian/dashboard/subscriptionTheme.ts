/**
 * 订阅看板展示标签（方案 A）。金额不在此文件；仅枚举 → 中文文案。
 */
import type {
  SubFlag,
  SubPayMethod,
  SubReviewReason,
  SubServiceCategory,
} from "@/lib/dashboard/subscription-validation";

export const SUB_PAY_LABELS: Record<SubPayMethod, string> = {
  card_hsbc: "汇丰卡",
  card_other: "其他卡",
  unknown: "未明",
};

export const SUB_CATEGORY_LABELS: Record<SubServiceCategory, string> = {
  phone: "通讯",
  cloud: "云服务",
  media: "影音",
  dev: "开发",
  domain: "域名",
  vpn: "VPN",
  sport: "运动",
  other: "其他",
};

export const SUB_FLAG_LABELS: Record<SubFlag, string> = {
  none: "",
  duplicate: "重复",
  unused: "闲置",
  review: "待审",
};

export const SUB_REVIEW_REASON_LABELS: Record<SubReviewReason, string> = {
  duplicate: "重复订阅",
  unused: "长期未用",
  big_spender: "支出偏高",
  price_rise: "涨价",
};

export const SUB_CYCLE_LABELS: Record<string, string> = {
  monthly: "按月",
  yearly: "按年",
  every_30_days: "每 30 天",
  every_360_days: "每 360 天",
  every_2_years: "每两年",
};

export type SubAllSortKey = "monthly_sgd" | "next_renewal";
