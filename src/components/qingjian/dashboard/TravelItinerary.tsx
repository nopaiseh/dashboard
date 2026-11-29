import { EmptyBlock } from "./EmptyBlock";
import {
  formatTravelDate,
  formatTravelTimeOnly,
  formatTravelTzAbbr,
} from "./travelFormat";
import type { TravelItineraryData } from "./travelModel";
import { TRAVEL_ITINERARY_KIND_LABELS } from "./travelTheme";

export function TravelItinerary({ data }: { data: TravelItineraryData }) {
  if (data.days.length === 0) {
    return (
      <EmptyBlock
        title={data.title}
        message={data.empty_text ?? "暂无每日行程"}
      />
    );
  }

  return (
    <article className={"k-travelPanel"} aria-label="每日行程">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}
      <div className={"k-travelDays"}>
        {data.days.map((day, dayIdx) => (
          <section
            key={day.date}
            className={"k-travelDay"}
            aria-labelledby={`travel-day-${day.date}`}
          >
            <h4 id={`travel-day-${day.date}`} className={"k-travelDayTitle"}>
              第 {dayIdx + 1} 天 · {formatTravelDate(day.date)}
            </h4>
            {day.items.length === 0 ? (
              <p className={"k-travelMuted"}>本日暂无安排</p>
            ) : (
              <ol className={"k-travelTimeline"}>
                {day.items.map((item, i) => {
                  const hasTime = Boolean(item.at && item.tz);
                  return (
                    <li
                      key={`${day.date}-${item.title}-${i}`}
                      className={"k-travelTimelineItem"}
                    >
                      <div className={"k-travelTimelineTime"} aria-hidden={!hasTime}>
                        {hasTime ? (
                          <>
                            <span className={"k-travelTime"}>
                              {formatTravelTimeOnly(item.at!, item.tz!)}
                            </span>
                            <span className={"k-travelTz"}>
                              {formatTravelTzAbbr(item.at!, item.tz!)}
                            </span>
                          </>
                        ) : (
                          <span className={"k-travelTimeOpen"}>全日</span>
                        )}
                      </div>
                      <div className={"k-travelTimelineRail"} aria-hidden="true">
                        <span className={"k-travelTimelineDot"} />
                      </div>
                      <div className={"k-travelTimelineCard"}>
                        <div className={"k-travelCardHead"}>
                          <strong>{item.title}</strong>
                          <span className={"chip chipNeutral"}>
                            {TRAVEL_ITINERARY_KIND_LABELS[item.kind]}
                          </span>
                        </div>
                        {item.transit_note ? (
                          <p className={"k-travelMeta"}>
                            交通：{item.transit_note}
                          </p>
                        ) : null}
                        {item.note ? (
                          <p className={"k-travelNote"}>{item.note}</p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}
