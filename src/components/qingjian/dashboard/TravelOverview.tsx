import {
  formatTravelCountdown,
  formatTravelDate,
  travelBookingStatusChipClass,
  travelCountdownDays,
} from "./travelFormat";
import type { TravelOverviewData } from "./travelModel";
import { EmptyBlock } from "./EmptyBlock";

export function TravelOverview({
  data,
  now,
}: {
  data: TravelOverviewData;
  now?: Date;
}) {
  const empty =
    data.destinations.length === 0 &&
    Boolean(data.empty_text?.trim());
  if (empty) {
    return (
      <EmptyBlock title={data.title} message={data.empty_text} />
    );
  }

  const days = travelCountdownDays(data.start_date, now ?? new Date());
  const countdown = formatTravelCountdown(days);

  return (
    <article className={"k-travelPanel"} aria-label="行程概览">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}

      <p className={"k-travelCountdown"} aria-live="polite">
        {countdown}
      </p>

      <dl className={"k-travelDl"}>
        <div>
          <dt>目的地</dt>
          <dd>{data.destinations.join("、")}</dd>
        </div>
        <div>
          <dt>日期</dt>
          <dd>
            {formatTravelDate(data.start_date)}
            {" — "}
            {formatTravelDate(data.end_date)}
          </dd>
        </div>
        {data.companions.length > 0 ? (
          <div>
            <dt>同行</dt>
            <dd>{data.companions.join("、")}</dd>
          </div>
        ) : null}
      </dl>

      {data.statuses.length > 0 ? (
        <ul className={"k-travelStatusList"} aria-label="预订状态">
          {data.statuses.map((s) => (
            <li key={`${s.label}-${s.status}`}>
              <span className={"k-travelStatusLabel"}>{s.label}</span>
              <span className={travelBookingStatusChipClass(s.status)}>
                {s.status}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {data.note ? <p className={"k-travelNote"}>{data.note}</p> : null}
    </article>
  );
}
