import Link from "next/link";
import {
  agentAgAttr,
  agentSealChar,
  OWNER_SEAL_CHAR,
  ownerAgAttr,
} from "@/lib/agent-role-style";
import type { CalendarEventPublic } from "@/lib/calendar/types";
import {
  addDaysYmd,
  eventTouchesLocalDay,
  formatEventTimeLabel,
  formatYmd,
  monthRangeContaining,
  weekRangeContaining,
  zonedMidnightIso,
} from "@/lib/calendar/time";
import { CalendarEventEditor } from "./CalendarEventEditor";

const WEEKDAY_SHORT = ["一", "二", "三", "四", "五", "六", "日"] as const;

function eventChipProps(ev: CalendarEventPublic): {
  ag: string;
  seal: string;
  name: string;
} {
  if (!ev.agent_id || ev.actor_type === "user") {
    return { ag: ownerAgAttr(), seal: OWNER_SEAL_CHAR, name: "阁主" };
  }
  const slug = ev.agent_slug ?? "";
  const name = (ev.agent_name ?? slug) || "专员";
  return {
    ag: agentAgAttr(slug),
    seal: agentSealChar(name),
    name,
  };
}

function monthGridDays(
  year: number,
  month: number,
): string[] {
  const firstIso = zonedMidnightIso(year, month, 1);
  const week = weekRangeContaining(new Date(firstIso));
  const monday = week.days[0]!;
  const [ys, ms, ds] = monday.split("-").map(Number) as [number, number, number];
  const days: string[] = [];
  for (let i = 0; i < 42; i++) {
    const d = addDaysYmd(ys, ms, ds, i);
    days.push(
      `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`,
    );
  }
  const lastInMonth = days.findLastIndex((ymd) => {
    const [, m] = ymd.split("-").map(Number);
    return m === month;
  });
  return days.slice(0, Math.max(35, Math.ceil((lastInMonth + 1) / 7) * 7));
}

export function CalendarMonthView({
  events,
  now = new Date(),
}: {
  events: CalendarEventPublic[];
  now?: Date;
}) {
  const { year, month } = monthRangeContaining(now);
  const todayYmd = formatYmd(now);
  const days = monthGridDays(year, month);
  const title = `${year}年${month}月`;

  return (
    <div className={"qj-calMonth"}>
      <header className={"qj-pageTitleRow"}>
        <div className={"qj-calMonthHead"}>
          <Link href="/" className={"qj-homeCalMonthLink"}>
            ← 首页
          </Link>
          <h1>{title}</h1>
        </div>
      </header>

      <div
        className={"qj-calMonthGrid"}
        role="grid"
        aria-label={`${title} 月历`}
      >
        <div className={"qj-calMonthDow"} role="row">
          {WEEKDAY_SHORT.map((d) => (
            <div key={d} role="columnheader" className={"qj-calMonthDowCell"}>
              {d}
            </div>
          ))}
        </div>
        <div className={"qj-calMonthBody"} role="rowgroup">
          {chunk(days, 7).map((week) => (
            <div key={week[0]} className={"qj-calMonthWeek"} role="row">
              {week.map((ymd) => {
                const inMonth = Number(ymd.split("-")[1]) === month;
                const isToday = ymd === todayYmd;
                const dayEvents = events.filter((e) =>
                  eventTouchesLocalDay(
                    e.starts_at,
                    e.ends_at,
                    e.all_day,
                    ymd,
                  ),
                );
                return (
                  <div
                    key={ymd}
                    role="gridcell"
                    aria-selected={isToday || undefined}
                    className={[
                      "qj-calMonthCell",
                      inMonth ? "" : "qj-calMonthCellMuted",
                      isToday ? "qj-calMonthCellToday" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <span className={"qj-calMonthCellDom"} aria-label={ymd}>
                      {Number(ymd.split("-")[2])}
                    </span>
                    <ul className={"qj-calMonthCellEvents"}>
                      {dayEvents.slice(0, 3).map((ev) => {
                        const chip = eventChipProps(ev);
                        return (
                          <li key={ev.id}>
                            <span
                              className={"qj-calMonthChip"}
                              data-ag={chip.ag || undefined}
                              title={`${chip.name}：${ev.title}`}
                            >
                              <span aria-hidden="true">{chip.seal}</span>{" "}
                              {ev.title}
                            </span>
                          </li>
                        );
                      })}
                      {dayEvents.length > 3 ? (
                        <li className={"qj-calMonthMore"}>
                          +{dayEvents.length - 3}
                        </li>
                      ) : null}
                    </ul>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <section className={"qj-calMonthAgenda"} aria-labelledby="month-agenda">
        <h2 id="month-agenda">本月日程</h2>
        {events.length === 0 ? (
          <p className={"qj-homeCalEmpty"} role="status">
            本月没有日程
          </p>
        ) : (
          <ul className={"qj-homeCalList"}>
            {events.map((ev) => {
              const chip = eventChipProps(ev);
              return (
                <li key={ev.id}>
                  <article
                    className={"qj-calEventChip"}
                    data-ag={chip.ag || undefined}
                  >
                    <span className={"qj-calEventSeal"} aria-hidden="true">
                      {chip.seal}
                    </span>
                    <div className={"qj-calEventBody"}>
                      <p className={"qj-calEventTitle"}>
                        <span className={"qj-sr-only"}>{chip.name}：</span>
                        {ev.title}
                      </p>
                      <p className={"qj-calEventMeta"}>
                        {formatYmd(new Date(ev.starts_at))} ·{" "}
                        {formatEventTimeLabel(
                          ev.starts_at,
                          ev.ends_at,
                          ev.all_day,
                        )}
                      </p>
                      <CalendarEventEditor
                        mode="edit"
                        eventId={ev.id}
                        initial={{
                          title: ev.title,
                          notes: ev.notes,
                          starts_at: ev.starts_at,
                          ends_at: ev.ends_at ?? "",
                          all_day: ev.all_day,
                        }}
                      />
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CalendarEventEditor />
    </div>
  );
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}
