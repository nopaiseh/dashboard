import { EmptyBlock } from "./EmptyBlock";
import { formatTravelMoney } from "./travelFormat";
import type {
  TravelCandidateItem,
  TravelCandidatesData,
} from "./travelModel";

/**
 * 候选比价：`source` / `notes` 一律纯文本节点，不做链接或 HTML。
 */
export function TravelCandidates({ data }: { data: TravelCandidatesData }) {
  const empty = data.flights.length === 0 && data.hotels.length === 0;
  if (empty) {
    return (
      <EmptyBlock
        title={data.title}
        message={data.empty_text ?? "暂无候选方案"}
      />
    );
  }

  return (
    <article className={"k-travelPanel"} aria-label="候选">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}

      {data.flights.length > 0 ? (
        <CandidateGroup title="航班候选" items={data.flights} />
      ) : null}
      {data.hotels.length > 0 ? (
        <CandidateGroup title="住宿候选" items={data.hotels} />
      ) : null}

      {data.note ? <p className={"k-travelNote"}>{data.note}</p> : null}
    </article>
  );
}

function CandidateGroup({
  title,
  items,
}: {
  title: string;
  items: TravelCandidateItem[];
}) {
  return (
    <section className={"k-travelCandGroup"}>
      <h4 className={"k-travelSubhead"}>{title}</h4>
      <ul className={"k-travelCandList"}>
        {items.map((item, i) => (
          <li key={`${item.label}-${i}`} className={"k-travelCard"}>
            <header className={"k-travelCardHead"}>
              <strong>{item.label}</strong>
              <b className={"k-travelPrice"}>
                {formatTravelMoney(item.price, item.currency, 0)}
              </b>
            </header>
            {/* plain text only — never <a> / dangerouslySetInnerHTML */}
            <p className={"k-travelMeta"}>
              来源：<span>{item.source}</span>
            </p>
            {item.notes ? (
              <p className={"k-travelNote"}>
                <span>{item.notes}</span>
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
