import { EmptyBlock } from "./EmptyBlock";
import {
  formatTravelDateTime,
  formatTravelRefTail,
  travelBookingStatusChipClass,
} from "./travelFormat";
import type { TravelStaysData } from "./travelModel";

export function TravelStays({ data }: { data: TravelStaysData }) {
  if (data.stays.length === 0) {
    return (
      <EmptyBlock
        title={data.title}
        message={data.empty_text ?? "暂无住宿安排"}
      />
    );
  }

  return (
    <article className={"k-travelPanel"} aria-label="住宿">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}
      <ul className={"k-travelStayList"}>
        {data.stays.map((stay, i) => {
          const ref = formatTravelRefTail(stay.ref_tail);
          return (
            <li key={`${stay.name}-${stay.check_in_at}-${i}`} className={"k-travelCard"}>
              <header className={"k-travelCardHead"}>
                <strong>{stay.name}</strong>
                {stay.status ? (
                  <span className={travelBookingStatusChipClass(stay.status)}>
                    {stay.status}
                  </span>
                ) : null}
              </header>
              <p className={"k-travelAddress"}>{stay.address}</p>
              <dl className={"k-travelDl k-travelDlCompact"}>
                <div>
                  <dt>入住</dt>
                  <dd>
                    {formatTravelDateTime(stay.check_in_at, stay.check_in_tz)}
                  </dd>
                </div>
                <div>
                  <dt>离店</dt>
                  <dd>
                    {formatTravelDateTime(stay.check_out_at, stay.check_out_tz)}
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
                <div>
                  <dt>取消政策</dt>
                  <dd>
                    {stay.free_cancellation
                      ? stay.free_cancellation_until
                        ? `免费取消至 ${formatTravelDateTime(stay.free_cancellation_until, stay.check_in_tz)}`
                        : "可免费取消"
                      : "无免费取消"}
                  </dd>
                </div>
              </dl>
              {stay.note ? <p className={"k-travelNote"}>{stay.note}</p> : null}
            </li>
          );
        })}
      </ul>
    </article>
  );
}
