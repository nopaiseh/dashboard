import { EmptyBlock } from "./EmptyBlock";
import {
  formatTravelDateTime,
  formatTravelRefTail,
  travelBookingStatusChipClass,
} from "./travelFormat";
import type { TravelTransportData } from "./travelModel";
import { TRAVEL_MODE_LABELS } from "./travelTheme";

export function TravelTransport({ data }: { data: TravelTransportData }) {
  if (data.legs.length === 0) {
    return (
      <EmptyBlock
        title={data.title}
        message={data.empty_text ?? "暂无交通安排"}
      />
    );
  }

  return (
    <article className={"k-travelPanel"} aria-label="交通">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}
      <ul className={"k-travelLegList"}>
        {data.legs.map((leg, i) => {
          const ref = formatTravelRefTail(leg.ref_tail);
          return (
            <li key={`${leg.service_number}-${leg.depart_at}-${i}`} className={"k-travelCard"}>
              <header className={"k-travelCardHead"}>
                <div>
                  <span className={"k-travelMode"}>
                    {TRAVEL_MODE_LABELS[leg.mode]}
                  </span>
                  <strong className={"k-travelService"}>{leg.service_number}</strong>
                </div>
                <span className={travelBookingStatusChipClass(leg.status)}>
                  {leg.status}
                </span>
              </header>
              <dl className={"k-travelDl k-travelDlCompact"}>
                <div>
                  <dt>出发</dt>
                  <dd>
                    {formatTravelDateTime(leg.depart_at, leg.depart_tz)}
                    {leg.from_terminal ? ` · ${leg.from_terminal}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>到达</dt>
                  <dd>
                    {formatTravelDateTime(leg.arrive_at, leg.arrive_tz)}
                    {leg.to_terminal ? ` · ${leg.to_terminal}` : ""}
                  </dd>
                </div>
                {ref ? (
                  <div>
                    <dt>订票尾号</dt>
                    <dd>
                      <span className={"k-travelRef"}>{ref}</span>
                    </dd>
                  </div>
                ) : null}
                {leg.check_in ? (
                  <div>
                    <dt>值机</dt>
                    <dd>{leg.check_in}</dd>
                  </div>
                ) : null}
                {leg.baggage ? (
                  <div>
                    <dt>行李</dt>
                    <dd>{leg.baggage}</dd>
                  </div>
                ) : null}
              </dl>
              {leg.note ? <p className={"k-travelNote"}>{leg.note}</p> : null}
            </li>
          );
        })}
      </ul>
    </article>
  );
}
