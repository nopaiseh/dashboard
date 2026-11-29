import { EmptyBlock } from "./EmptyBlock";
import {
  formatTravelMonth,
  travelDocumentStatusChipClass,
} from "./travelFormat";
import type { TravelDocumentsData } from "./travelModel";
import { TRAVEL_DOCUMENT_KIND_LABELS } from "./travelTheme";

export function TravelDocuments({ data }: { data: TravelDocumentsData }) {
  if (data.items.length === 0) {
    return (
      <EmptyBlock
        title={data.title}
        message={data.empty_text ?? "暂无证件记录"}
      />
    );
  }

  return (
    <article className={"k-travelPanel"} aria-label="证件">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}
      <ul className={"k-travelDocList"}>
        {data.items.map((item, i) => {
          const label =
            item.label?.trim() || TRAVEL_DOCUMENT_KIND_LABELS[item.kind];
          return (
            <li key={`${item.kind}-${label}-${i}`} className={"k-travelDocRow"}>
              <div>
                <strong>{label}</strong>
                <span className={"k-travelMuted"}>
                  {TRAVEL_DOCUMENT_KIND_LABELS[item.kind]}
                  {item.expiry_month
                    ? ` · 到期 ${formatTravelMonth(item.expiry_month)}`
                    : ""}
                </span>
              </div>
              <span className={travelDocumentStatusChipClass(item.status)}>
                {item.status}
              </span>
            </li>
          );
        })}
      </ul>
    </article>
  );
}
