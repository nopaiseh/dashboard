/**
 * 旅行看板视图模型（由 parseTravelModel 从分区 blocks 解析）。
 * 字段对齐 travel-validation.ts；禁止在此写入真实订票数据。
 */
import type { TravelBlockSlot } from "@/lib/travel-block-keys";
import type { DashboardBlockPublic } from "@/lib/dashboard/types";

export type TravelBookingStatus = "已订" | "待订" | "待定";
export type TravelDocumentStatus = "已备" | "未备";
export type TravelTransportMode = "flight" | "train" | "bus";
export type TravelItineraryKind = "sight" | "restaurant" | "reservation";
export type TravelDocumentKind =
  | "passport"
  | "visa"
  | "e_arrival"
  | "insurance"
  | "other";
export type TravelTodoKind =
  | "book"
  | "check_in"
  | "pack"
  | "document"
  | "remind"
  | "other";

export type TravelOverviewData = {
  title?: string;
  destinations: string[];
  start_date: string;
  end_date: string;
  companions: string[];
  statuses: Array<{ label: string; status: TravelBookingStatus }>;
  note?: string;
  empty_text?: string;
};

export type TravelTransportLeg = {
  mode: TravelTransportMode;
  service_number: string;
  depart_at: string;
  depart_tz: string;
  arrive_at: string;
  arrive_tz: string;
  from_terminal?: string;
  to_terminal?: string;
  ref_tail?: string;
  booked?: boolean;
  check_in?: string;
  baggage?: string;
  status: TravelBookingStatus;
  note?: string;
};

export type TravelTransportData = {
  title?: string;
  legs: TravelTransportLeg[];
  empty_text?: string;
};

export type TravelStay = {
  name: string;
  address: string;
  check_in_at: string;
  check_in_tz: string;
  check_out_at: string;
  check_out_tz: string;
  ref_tail?: string;
  booked?: boolean;
  free_cancellation: boolean;
  free_cancellation_until?: string;
  status?: TravelBookingStatus;
  note?: string;
};

export type TravelStaysData = {
  title?: string;
  stays: TravelStay[];
  empty_text?: string;
};

export type TravelItineraryItem = {
  kind: TravelItineraryKind;
  title: string;
  at?: string;
  tz?: string;
  transit_note?: string;
  note?: string;
};

export type TravelItineraryDay = {
  date: string;
  items: TravelItineraryItem[];
};

export type TravelItineraryData = {
  title?: string;
  days: TravelItineraryDay[];
  empty_text?: string;
};

export type TravelDocumentItem = {
  kind: TravelDocumentKind;
  label?: string;
  status: TravelDocumentStatus;
  expiry_month?: string;
};

export type TravelDocumentsData = {
  title?: string;
  items: TravelDocumentItem[];
  empty_text?: string;
};

export type TravelBudgetData = {
  title?: string;
  estimate: number;
  actual?: number;
  currency: string;
  per_person?: number;
  note?: string;
  empty_text?: string;
};

export type TravelTodoItem = {
  title: string;
  due?: string;
  done: boolean;
  kind: TravelTodoKind;
  note?: string;
};

export type TravelTodosData = {
  title?: string;
  items: TravelTodoItem[];
  empty_text?: string;
};

export type TravelPackingItem = {
  label: string;
  done: boolean;
};

export type TravelEmergencyContact = {
  label: string;
  phone: string;
};

export type TravelPackingEmergencyData = {
  title?: string;
  packing: TravelPackingItem[];
  emergency: TravelEmergencyContact[];
  empty_text?: string;
};

export type TravelCandidateItem = {
  label: string;
  price: number;
  currency: string;
  notes?: string;
  source: string;
};

export type TravelCandidatesData = {
  title?: string;
  flights: TravelCandidateItem[];
  hotels: TravelCandidateItem[];
  note?: string;
  empty_text?: string;
};

export type TravelSlotPayload =
  | { slot: "overview"; data: TravelOverviewData }
  | { slot: "transport"; data: TravelTransportData }
  | { slot: "stays"; data: TravelStaysData }
  | { slot: "itinerary"; data: TravelItineraryData }
  | { slot: "documents"; data: TravelDocumentsData }
  | { slot: "budget"; data: TravelBudgetData }
  | { slot: "todos"; data: TravelTodosData }
  | { slot: "packing_emergency"; data: TravelPackingEmergencyData }
  | { slot: "candidates"; data: TravelCandidatesData };

/** 某槽位：专用数据，或回退到通用 BlockRenderer。 */
export type TravelSlotView =
  | { kind: "parsed"; payload: TravelSlotPayload }
  | { kind: "fallback"; block: DashboardBlockPublic }
  | { kind: "missing"; empty_text?: string };

export type TravelTripView = {
  /** 侧栏 id：trip slug 或 TRAVEL_DEFAULT_TRIP_ID。 */
  id: string;
  /** 展示名（概览 title / slug）。 */
  label: string;
  tripSlug: string | undefined;
  slots: Partial<Record<TravelBlockSlot, TravelSlotView>>;
};

export type TravelViewModel = {
  trips: TravelTripView[];
  /** 分区内非旅行 key 的块，通用渲染。 */
  extras: DashboardBlockPublic[];
};

export function emptyTravelViewModel(): TravelViewModel {
  return { trips: [], extras: [] };
}
