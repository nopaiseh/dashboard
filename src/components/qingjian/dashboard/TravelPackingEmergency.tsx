import { EmptyBlock } from "./EmptyBlock";
import type { TravelPackingEmergencyData } from "./travelModel";

export function TravelPackingEmergency({
  data,
}: {
  data: TravelPackingEmergencyData;
}) {
  const empty =
    data.packing.length === 0 && data.emergency.length === 0;
  if (empty) {
    return (
      <EmptyBlock
        title={data.title}
        message={data.empty_text ?? "暂无行李与紧急联系人"}
      />
    );
  }

  return (
    <article className={"k-travelPanel"} aria-label="行李与紧急">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}

      {data.packing.length > 0 ? (
        <section aria-labelledby="travel-packing-h">
          <h4 id="travel-packing-h" className={"k-travelSubhead"}>
            行李清单
          </h4>
          <ul className={"k-travelPackList"}>
            {data.packing.map((item, i) => (
              <li
                key={`${item.label}-${i}`}
                className={item.done ? "done" : undefined}
              >
                <span aria-hidden="true">{item.done ? "✓" : "○"}</span>
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.emergency.length > 0 ? (
        <section aria-labelledby="travel-emergency-h">
          <h4 id="travel-emergency-h" className={"k-travelSubhead"}>
            紧急联系
          </h4>
          <ul className={"k-travelEmergencyList"}>
            {data.emergency.map((item, i) => (
              <li key={`${item.label}-${i}`}>
                <strong>{item.label}</strong>
                <span className={"k-travelPhone"}>{item.phone}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
