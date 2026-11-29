/**
 * 从真实 dashboard section blocks 解析旅行视图模型。
 * 按 payload.block_key（travel_<trip>_<slot>）分组；字段对齐 travel-validation.ts。
 * 结构无法识别时回退到通用 BlockRenderer（kind: "fallback"）。
 * 不引用示例数字；禁止解密失败块进入专用渲染。
 */
import { expectedTravelBlockType } from "@/lib/dashboard/travel-validation";
import type { DashboardSectionPublic } from "@/lib/dashboard/types";
import {
  isTravelBlockKey,
  parseTravelBlockKey,
  type TravelBlockSlot,
} from "@/lib/travel-block-keys";
import { isSensitivePayloadKey } from "./format";
import {
  emptyTravelViewModel,
  type TravelBookingStatus,
  type TravelBudgetData,
  type TravelCandidateItem,
  type TravelCandidatesData,
  type TravelDocumentItem,
  type TravelDocumentKind,
  type TravelDocumentsData,
  type TravelDocumentStatus,
  type TravelEmergencyContact,
  type TravelItineraryData,
  type TravelItineraryDay,
  type TravelItineraryItem,
  type TravelItineraryKind,
  type TravelOverviewData,
  type TravelPackingEmergencyData,
  type TravelPackingItem,
  type TravelSlotPayload,
  type TravelSlotView,
  type TravelStay,
  type TravelStaysData,
  type TravelTodoItem,
  type TravelTodoKind,
  type TravelTodosData,
  type TravelTransportData,
  type TravelTransportLeg,
  type TravelTransportMode,
  type TravelTripView,
  type TravelViewModel,
} from "./travelModel";
import { TRAVEL_DEFAULT_TRIP_ID } from "./travelTheme";

const BOOKING_STATUS = new Set<TravelBookingStatus>(["已订", "待订", "待定"]);
const DOC_STATUS = new Set<TravelDocumentStatus>(["已备", "未备"]);
const MODES = new Set<TravelTransportMode>(["flight", "train", "bus"]);
const ITIN_KINDS = new Set<TravelItineraryKind>([
  "sight",
  "restaurant",
  "reservation",
]);
const DOC_KINDS = new Set<TravelDocumentKind>([
  "passport",
  "visa",
  "e_arrival",
  "insurance",
  "other",
]);
const TODO_KINDS = new Set<TravelTodoKind>([
  "book",
  "check_in",
  "pack",
  "document",
  "remind",
  "other",
]);

function clean(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (isSensitivePayloadKey(k)) continue;
    out[k] = v;
  }
  return out;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function bool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function tripIdOf(trip: string | undefined): string {
  return trip ?? TRAVEL_DEFAULT_TRIP_ID;
}

function bookingStatus(v: unknown): TravelBookingStatus | undefined {
  return typeof v === "string" && BOOKING_STATUS.has(v as TravelBookingStatus)
    ? (v as TravelBookingStatus)
    : undefined;
}

function parseOverview(p: Record<string, unknown>): TravelOverviewData | null {
  if (!Array.isArray(p.destinations) || !str(p.start_date) || !str(p.end_date)) {
    return null;
  }
  const destinations = p.destinations
    .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
    .map((d) => d.trim());
  if (destinations.length === 0) return null;
  const companions = Array.isArray(p.companions)
    ? p.companions
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        .map((c) => c.trim())
    : [];
  const statuses: TravelOverviewData["statuses"] = [];
  if (Array.isArray(p.statuses)) {
    for (const raw of p.statuses) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const row = raw as Record<string, unknown>;
      const label = str(row.label)?.trim();
      const status = bookingStatus(row.status);
      if (!label || !status) continue;
      statuses.push({ label, status });
    }
  }
  return {
    title: str(p.title)?.trim() || undefined,
    destinations,
    start_date: str(p.start_date)!,
    end_date: str(p.end_date)!,
    companions,
    statuses,
    note: str(p.note)?.trim() || undefined,
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseLeg(raw: unknown): TravelTransportLeg | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const mode = str(r.mode);
  if (!mode || !MODES.has(mode as TravelTransportMode)) return null;
  const service_number = str(r.service_number)?.trim();
  const depart_at = str(r.depart_at);
  const depart_tz = str(r.depart_tz);
  const arrive_at = str(r.arrive_at);
  const arrive_tz = str(r.arrive_tz);
  const status = bookingStatus(r.status);
  if (
    !service_number ||
    !depart_at ||
    !depart_tz ||
    !arrive_at ||
    !arrive_tz ||
    !status
  ) {
    return null;
  }
  const ref = str(r.ref_tail)?.trim();
  return {
    mode: mode as TravelTransportMode,
    service_number,
    depart_at,
    depart_tz,
    arrive_at,
    arrive_tz,
    from_terminal: str(r.from_terminal)?.trim() || undefined,
    to_terminal: str(r.to_terminal)?.trim() || undefined,
    ref_tail: ref && ref.length <= 2 ? ref : undefined,
    booked: bool(r.booked),
    check_in: str(r.check_in)?.trim() || undefined,
    baggage: str(r.baggage)?.trim() || undefined,
    status,
    note: str(r.note)?.trim() || undefined,
  };
}

function parseTransport(p: Record<string, unknown>): TravelTransportData | null {
  if (!Array.isArray(p.legs)) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    legs: p.legs.map(parseLeg).filter((x): x is TravelTransportLeg => x !== null),
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseStay(raw: unknown): TravelStay | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name)?.trim();
  const address = str(r.address)?.trim();
  const check_in_at = str(r.check_in_at);
  const check_in_tz = str(r.check_in_tz);
  const check_out_at = str(r.check_out_at);
  const check_out_tz = str(r.check_out_tz);
  const free_cancellation = bool(r.free_cancellation);
  if (
    !name ||
    !address ||
    !check_in_at ||
    !check_in_tz ||
    !check_out_at ||
    !check_out_tz ||
    free_cancellation === undefined
  ) {
    return null;
  }
  const ref = str(r.ref_tail)?.trim();
  return {
    name,
    address,
    check_in_at,
    check_in_tz,
    check_out_at,
    check_out_tz,
    ref_tail: ref && ref.length <= 2 ? ref : undefined,
    booked: bool(r.booked),
    free_cancellation,
    free_cancellation_until: str(r.free_cancellation_until) || undefined,
    status: bookingStatus(r.status),
    note: str(r.note)?.trim() || undefined,
  };
}

function parseStays(p: Record<string, unknown>): TravelStaysData | null {
  if (!Array.isArray(p.stays)) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    stays: p.stays.map(parseStay).filter((x): x is TravelStay => x !== null),
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseItineraryItem(raw: unknown): TravelItineraryItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const kind = str(r.kind);
  const title = str(r.title)?.trim();
  if (!kind || !ITIN_KINDS.has(kind as TravelItineraryKind) || !title) {
    return null;
  }
  const at = str(r.at);
  const tz = str(r.tz);
  if ((at !== undefined) !== (tz !== undefined)) {
    // unpaired → drop times, keep item
    return {
      kind: kind as TravelItineraryKind,
      title,
      transit_note: str(r.transit_note)?.trim() || undefined,
      note: str(r.note)?.trim() || undefined,
    };
  }
  return {
    kind: kind as TravelItineraryKind,
    title,
    at,
    tz,
    transit_note: str(r.transit_note)?.trim() || undefined,
    note: str(r.note)?.trim() || undefined,
  };
}

function parseItineraryDay(raw: unknown): TravelItineraryDay | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const date = str(r.date);
  if (!date || !Array.isArray(r.items)) return null;
  return {
    date,
    items: r.items
      .map(parseItineraryItem)
      .filter((x): x is TravelItineraryItem => x !== null),
  };
}

function parseItinerary(p: Record<string, unknown>): TravelItineraryData | null {
  if (!Array.isArray(p.days)) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    days: p.days
      .map(parseItineraryDay)
      .filter((x): x is TravelItineraryDay => x !== null),
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseDocument(raw: unknown): TravelDocumentItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const kind = str(r.kind);
  const status = str(r.status);
  if (
    !kind ||
    !DOC_KINDS.has(kind as TravelDocumentKind) ||
    !status ||
    !DOC_STATUS.has(status as TravelDocumentStatus)
  ) {
    return null;
  }
  return {
    kind: kind as TravelDocumentKind,
    label: str(r.label)?.trim() || undefined,
    status: status as TravelDocumentStatus,
    expiry_month: str(r.expiry_month) || undefined,
  };
}

function parseDocuments(p: Record<string, unknown>): TravelDocumentsData | null {
  if (!Array.isArray(p.items)) return null;
  // Generic list items are strings — reject so BlockRenderer can handle.
  if (p.items.some((x) => typeof x === "string")) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    items: p.items
      .map(parseDocument)
      .filter((x): x is TravelDocumentItem => x !== null),
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseBudget(p: Record<string, unknown>): TravelBudgetData | null {
  const estimate = num(p.estimate);
  const currency = str(p.currency)?.trim();
  if (estimate === undefined || !currency) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    estimate,
    actual: num(p.actual),
    currency,
    per_person: num(p.per_person),
    note: str(p.note)?.trim() || undefined,
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseTodo(raw: unknown): TravelTodoItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title)?.trim();
  const done = bool(r.done);
  const kind = str(r.kind);
  if (
    !title ||
    done === undefined ||
    !kind ||
    !TODO_KINDS.has(kind as TravelTodoKind)
  ) {
    return null;
  }
  return {
    title,
    due: str(r.due) || undefined,
    done,
    kind: kind as TravelTodoKind,
    note: str(r.note)?.trim() || undefined,
  };
}

function parseTodos(p: Record<string, unknown>): TravelTodosData | null {
  if (!Array.isArray(p.items)) return null;
  if (p.items.some((x) => typeof x === "string")) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    items: p.items.map(parseTodo).filter((x): x is TravelTodoItem => x !== null),
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parsePackingItem(raw: unknown): TravelPackingItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const label = str(r.label)?.trim();
  const done = bool(r.done);
  if (!label || done === undefined) return null;
  return { label, done };
}

function parseEmergency(raw: unknown): TravelEmergencyContact | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const label = str(r.label)?.trim();
  const phone = str(r.phone)?.trim();
  if (!label || !phone) return null;
  return { label, phone };
}

function parsePackingEmergency(
  p: Record<string, unknown>,
): TravelPackingEmergencyData | null {
  if (!Array.isArray(p.packing) && !Array.isArray(p.emergency)) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    packing: Array.isArray(p.packing)
      ? p.packing
          .map(parsePackingItem)
          .filter((x): x is TravelPackingItem => x !== null)
      : [],
    emergency: Array.isArray(p.emergency)
      ? p.emergency
          .map(parseEmergency)
          .filter((x): x is TravelEmergencyContact => x !== null)
      : [],
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseCandidate(raw: unknown): TravelCandidateItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const label = str(r.label)?.trim();
  const price = num(r.price);
  const currency = str(r.currency)?.trim();
  const source = str(r.source)?.trim();
  if (!label || price === undefined || !currency || !source) return null;
  return {
    label,
    price,
    currency,
    notes: str(r.notes)?.trim() || undefined,
    source,
  };
}

function parseCandidates(
  p: Record<string, unknown>,
): TravelCandidatesData | null {
  if (!Array.isArray(p.flights) && !Array.isArray(p.hotels)) return null;
  return {
    title: str(p.title)?.trim() || undefined,
    flights: Array.isArray(p.flights)
      ? p.flights
          .map(parseCandidate)
          .filter((x): x is TravelCandidateItem => x !== null)
      : [],
    hotels: Array.isArray(p.hotels)
      ? p.hotels
          .map(parseCandidate)
          .filter((x): x is TravelCandidateItem => x !== null)
      : [],
    note: str(p.note)?.trim() || undefined,
    empty_text: str(p.empty_text)?.trim() || undefined,
  };
}

function parseSlotPayload(
  slot: TravelBlockSlot,
  payload: Record<string, unknown>,
): TravelSlotPayload | null {
  switch (slot) {
    case "overview": {
      const data = parseOverview(payload);
      return data ? { slot, data } : null;
    }
    case "transport": {
      const data = parseTransport(payload);
      return data ? { slot, data } : null;
    }
    case "stays": {
      const data = parseStays(payload);
      return data ? { slot, data } : null;
    }
    case "itinerary": {
      const data = parseItinerary(payload);
      return data ? { slot, data } : null;
    }
    case "documents": {
      const data = parseDocuments(payload);
      return data ? { slot, data } : null;
    }
    case "budget": {
      const data = parseBudget(payload);
      return data ? { slot, data } : null;
    }
    case "todos": {
      const data = parseTodos(payload);
      return data ? { slot, data } : null;
    }
    case "packing_emergency": {
      const data = parsePackingEmergency(payload);
      return data ? { slot, data } : null;
    }
    case "candidates": {
      const data = parseCandidates(payload);
      return data ? { slot, data } : null;
    }
  }
}

function payloadKey(payload: Record<string, unknown>): string | undefined {
  const k = payload.block_key;
  return typeof k === "string" ? k : undefined;
}

/**
 * 解析旅行分区。同 trip+slot 多块时保留 sort_order 较小者。
 */
export function parseTravelModel(
  section: DashboardSectionPublic,
): TravelViewModel {
  const model = emptyTravelViewModel();
  const tripMap = new Map<string, TravelTripView>();

  const ensureTrip = (trip: string | undefined): TravelTripView => {
    const id = tripIdOf(trip);
    let view = tripMap.get(id);
    if (!view) {
      view = {
        id,
        label: trip ?? "旅行",
        tripSlug: trip,
        slots: {},
      };
      tripMap.set(id, view);
    }
    return view;
  };

  const sorted = [...section.blocks].sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.created_at.localeCompare(b.created_at);
  });

  for (const block of sorted) {
    if (block.decrypt_failed) {
      model.extras.push(block);
      continue;
    }
    if (block.block_type === "headline") continue;

    const payload = clean(block.payload);
    const key = payloadKey(payload);
    if (!key || !isTravelBlockKey(key)) {
      model.extras.push(block);
      continue;
    }

    const parsedKey = parseTravelBlockKey(key);
    if (!parsedKey) {
      model.extras.push(block);
      continue;
    }

    const expected = expectedTravelBlockType(key);
    const trip = ensureTrip(parsedKey.trip);
    if (trip.slots[parsedKey.slot]) continue; // first wins

    if (expected && expected !== block.block_type) {
      trip.slots[parsedKey.slot] = { kind: "fallback", block };
      continue;
    }

    const parsed = parseSlotPayload(parsedKey.slot, payload);
    if (!parsed) {
      trip.slots[parsedKey.slot] = { kind: "fallback", block };
      continue;
    }

    trip.slots[parsedKey.slot] = { kind: "parsed", payload: parsed };

    if (parsedKey.slot === "overview" && parsed.slot === "overview") {
      const title = parsed.data.title?.trim();
      if (title) trip.label = title;
    }
  }

  // Stable trip order: default first, then slug alpha
  const trips = [...tripMap.values()].sort((a, b) => {
    if (a.id === TRAVEL_DEFAULT_TRIP_ID) return -1;
    if (b.id === TRAVEL_DEFAULT_TRIP_ID) return 1;
    return a.id.localeCompare(b.id);
  });

  // Fill missing slot markers so tabs can show empty_text
  for (const trip of trips) {
    // no-op: missing slots rendered as empty in UI
    void trip;
  }

  return { trips, extras: model.extras };
}

export function travelSlotView(
  trip: TravelTripView | undefined,
  slot: TravelBlockSlot,
): TravelSlotView {
  if (!trip) return { kind: "missing" };
  return trip.slots[slot] ?? { kind: "missing" };
}
