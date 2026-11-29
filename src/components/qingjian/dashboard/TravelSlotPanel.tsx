import { BlockRenderer } from "./BlockRenderer";
import { EmptyBlock } from "./EmptyBlock";
import { TravelBudget } from "./TravelBudget";
import { TravelCandidates } from "./TravelCandidates";
import { TravelDocuments } from "./TravelDocuments";
import { TravelItinerary } from "./TravelItinerary";
import { TravelOverview } from "./TravelOverview";
import { TravelPackingEmergency } from "./TravelPackingEmergency";
import { TravelStays } from "./TravelStays";
import { TravelTodos } from "./TravelTodos";
import { TravelTransport } from "./TravelTransport";
import type { TravelSlotView } from "./travelModel";
import { TRAVEL_SLOT_LABELS } from "./travelTheme";
import type { TravelBlockSlot } from "@/lib/travel-block-keys";

export function TravelSlotPanel({
  slot,
  view,
  now,
}: {
  slot: TravelBlockSlot;
  view: TravelSlotView;
  now?: Date;
}) {
  if (view.kind === "missing") {
    return (
      <EmptyBlock
        title={TRAVEL_SLOT_LABELS[slot]}
        message={view.empty_text ?? "暂无数据"}
      />
    );
  }

  if (view.kind === "fallback") {
    return <BlockRenderer block={view.block} />;
  }

  const { payload } = view;
  switch (payload.slot) {
    case "overview":
      return <TravelOverview data={payload.data} now={now} />;
    case "transport":
      return <TravelTransport data={payload.data} />;
    case "stays":
      return <TravelStays data={payload.data} />;
    case "itinerary":
      return <TravelItinerary data={payload.data} />;
    case "documents":
      return <TravelDocuments data={payload.data} />;
    case "budget":
      return <TravelBudget data={payload.data} />;
    case "todos":
      return <TravelTodos data={payload.data} />;
    case "packing_emergency":
      return <TravelPackingEmergency data={payload.data} />;
    case "candidates":
      return <TravelCandidates data={payload.data} />;
  }
}
