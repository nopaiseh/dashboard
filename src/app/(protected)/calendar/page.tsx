import { connection } from "next/server";
import { AppShell } from "@/components/qingjian/AppShell";
import { CalendarMonthView } from "@/components/qingjian/CalendarMonthView";
import { loadCalendarEventsInRange } from "@/lib/calendar/load";
import { monthRangeContaining } from "@/lib/calendar/time";
import { loadShellData, withUiReadGuard } from "@/lib/ui/page-helpers";

export const instant = false;

export default async function CalendarPage() {
  await connection();
  return withUiReadGuard(async () => {
    const now = new Date();
    const month = monthRangeContaining(now);
    const [{ siteName, counts }, events] = await Promise.all([
      loadShellData(),
      loadCalendarEventsInRange(month.startIso, month.endIso),
    ]);

    return (
      <AppShell active="today" counts={counts} siteName={siteName}>
        <CalendarMonthView events={events} now={now} />
      </AppShell>
    );
  });
}
