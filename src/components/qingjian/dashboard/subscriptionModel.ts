/**
 * 订阅看板视图模型。金额只来自 parseSubscriptionModel；缺段为 null。
 * 禁止在此写入示例数字。
 */
import type {
  SubCurrency,
  SubCycle,
  SubFlag,
  SubPayMethod,
  SubReviewReason,
  SubServiceCategory,
  SubUnit,
} from "@/lib/dashboard/subscription-validation";

export type SubConclusionData = {
  title: string;
  text: string;
};

export type SubMetricData = {
  title: string;
  value: number;
  label: string;
  unit: SubUnit | string;
  deltaMom?: number;
  emptyText?: string;
};

export type SubNext30Item = {
  service: string;
  amount: number;
  currency: SubCurrency;
  date: string;
  remindOn: string;
  pay: SubPayMethod;
  /** Writer-precomputed SGD equivalent when currency ≠ SGD. */
  monthlySgd?: number;
};

export type SubAllItem = {
  service: string;
  category: SubServiceCategory;
  amount: number;
  currency: SubCurrency;
  cycle: SubCycle;
  monthlySgd: number;
  nextRenewal: string;
  pay: SubPayMethod;
  autoRenew: boolean;
  flag: SubFlag;
};

export type SubByCategoryPoint = {
  /** Service-category enum key (chart `t`). */
  category: SubServiceCategory;
  value: number;
};

export type SubByCardItem = {
  pay: SubPayMethod;
  monthlySgd: number;
  count: number;
};

export type SubReviewItem = {
  service: string;
  reason: SubReviewReason;
  note: string;
};

export type SubTodoItem = {
  title: string;
  sub: string;
  due: string;
  overdue?: boolean;
  info?: boolean;
  irreversible?: boolean;
};

export type SubListBlock<T> = {
  title: string;
  items: T[];
  emptyText?: string;
};

export type SubChartBlock = {
  title: string;
  points: SubByCategoryPoint[];
  emptyText?: string;
};

export type SubTextBlock = {
  title: string;
  text: string;
  emptyText?: string;
};

export type SubscriptionViewModel = {
  conclusion: SubConclusionData | null;
  totalMonth: SubMetricData | null;
  totalYear: SubMetricData | null;
  next30: SubListBlock<SubNext30Item> | null;
  all: SubListBlock<SubAllItem> | null;
  byCategory: SubChartBlock | null;
  byCard: SubListBlock<SubByCardItem> | null;
  review: SubListBlock<SubReviewItem> | null;
  todos: SubListBlock<SubTodoItem> | null;
  assumptions: SubTextBlock | null;
};

export function emptySubscriptionViewModel(): SubscriptionViewModel {
  return {
    conclusion: null,
    totalMonth: null,
    totalYear: null,
    next30: null,
    all: null,
    byCategory: null,
    byCard: null,
    review: null,
    todos: null,
    assumptions: null,
  };
}
