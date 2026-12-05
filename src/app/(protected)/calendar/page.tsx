import { connection } from "next/server";
import { AppShell } from "@/components/qingjian/AppShell";
import { CalendarMonthView } from "@/components/qingjian/CalendarMonthView";
import { loadCalendarEventsInRange } from "@/lib/calendar/load";
import { monthRangeContaining } from "@/lib/calendar/time";
import type { CalendarEventPublic } from "@/lib/calendar/types";
import {
  isDataReadError,
  isSessionRequiredError,
} from "@/lib/read/errors";
import { loadShellData, withUiReadGuard } from "@/lib/ui/page-helpers";

export const instant = false;

export default async function CalendarPage() {
  await connection();
  return withUiReadGuard(async () => {
    const now = new Date();
    const month = monthRangeContaining(now);
    const { siteName, counts } = await loadShellData();

    let events: CalendarEventPublic[] = [];
    let loadError = false;
    try {
      events = await loadCalendarEventsInRange(month.startIso, month.endIso);
    } catch (err) {
      if (isSessionRequiredError(err)) throw err;
      loadError = true;
      console.error("[calendar] load failed", {
        table: isDataReadError(err) ? err.table : undefined,
      });
    }

    return (
      <AppShell active="today" counts={counts} siteName={siteName}>
        {loadError ? (
          <p className={"qj-homeCalEmpty"} role="alert">
            日程暂时无法加载。
          </p>
        ) : null}
        <CalendarMonthView events={events} now={now} />
      </AppShell>
    );
  });
}
