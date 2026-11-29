/**
 * 旅行看板标签与槽位文案（设计 token，非示例数据）。
 * 槽位顺序对齐 `TRAVEL_BLOCK_SLOTS` / 方案 C 顶栏。
 */
import {
  TRAVEL_BLOCK_SLOTS,
  type TravelBlockSlot,
} from "@/lib/travel-block-keys";

export const TRAVEL_SLOT_LABELS: Record<TravelBlockSlot, string> = {
  overview: "概览",
  transport: "交通",
  stays: "住宿",
  itinerary: "每日行程",
  documents: "证件",
  budget: "预算",
  todos: "待办",
  packing_emergency: "行李与紧急",
  candidates: "候选",
};

/** 顶栏九页签，顺序固定。 */
export const TRAVEL_TABS = TRAVEL_BLOCK_SLOTS.map((id) => ({
  id,
  label: TRAVEL_SLOT_LABELS[id],
}));

export type TravelTabId = TravelBlockSlot;

export const TRAVEL_MODE_LABELS: Record<"flight" | "train" | "bus", string> = {
  flight: "航班",
  train: "火车",
  bus: "巴士",
};

export const TRAVEL_ITINERARY_KIND_LABELS: Record<
  "sight" | "restaurant" | "reservation",
  string
> = {
  sight: "景点",
  restaurant: "餐饮",
  reservation: "预约",
};

export const TRAVEL_DOCUMENT_KIND_LABELS: Record<
  "passport" | "visa" | "e_arrival" | "insurance" | "other",
  string
> = {
  passport: "护照",
  visa: "签证",
  e_arrival: "入境卡",
  insurance: "保险",
  other: "其他",
};

export const TRAVEL_TODO_KIND_LABELS: Record<
  "book" | "check_in" | "pack" | "document" | "remind" | "other",
  string
> = {
  book: "预订",
  check_in: "值机",
  pack: "行李",
  document: "证件",
  remind: "提醒",
  other: "其他",
};

/** 无 trip slug 时侧栏占位 id。 */
export const TRAVEL_DEFAULT_TRIP_ID = "_default";
