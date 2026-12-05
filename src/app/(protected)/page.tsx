import { connection } from "next/server";
import { AppShell } from "@/components/qingjian/AppShell";
import { DashboardOverview } from "@/components/qingjian/DashboardOverview";
import { HomeCalendar } from "@/components/qingjian/HomeCalendar";
import { loadCalendarEventsInRange } from "@/lib/calendar/load";
import { weekRangeContaining } from "@/lib/calendar/time";
import type { CalendarEventPublic } from "@/lib/calendar/types";
import { loadAgents, loadDashboard } from "@/lib/read";
import {
  isDataReadError,
  isSessionRequiredError,
} from "@/lib/read/errors";
import { loadShellData, withUiReadGuard } from "@/lib/ui/page-helpers";

/** 与 layout 一致：全动态，避免 PPR 静态部分缺 nonce。 */
export const instant = false;

export default async function HomePage() {
  await connection();
  return withUiReadGuard(async () => {
    const now = new Date();
    const week = weekRangeContaining(now);
    const [{ siteName, counts }, dashboard, agents] = await Promise.all([
      loadShellData(),
      loadDashboard(),
      loadAgents(),
    ]);

    let events: CalendarEventPublic[] = [];
    let calendarError = false;
    try {
      events = await loadCalendarEventsInRange(week.startIso, week.endIso);
    } catch (err) {
      if (isSessionRequiredError(err)) throw err;
      calendarError = true;
      console.error("[home] calendar load failed", {
        table: isDataReadError(err) ? err.table : undefined,
      });
    }

    return (
      <AppShell active="today" counts={counts} siteName={siteName}>
        <HomeCalendar
          events={events}
          now={now}
          loadError={calendarError}
        />
        <DashboardOverview
          sections={dashboard.sections}
          agents={agents.map((a) => ({
            id: a.id,
            slug: a.slug,
            name: a.name,
          }))}
          now={now}
        />
      </AppShell>
    );
  });
}
