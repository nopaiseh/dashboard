import type { Counts } from "@/lib/read";
import { formatHeaderDateParts } from "@/lib/ui/format";
import type { NavTabId } from "@/lib/ui/labels";
import { BottomNav } from "./BottomNav";
import { TopNav } from "./TopNav";

export function AppShell({
  active,
  counts,
  siteName,
  children,
}: {
  active: NavTabId;
  counts: Counts | null;
  siteName: string;
  children: React.ReactNode;
}) {
  const headerDate = formatHeaderDateParts();
  return (
    <div className={"qj-app"}>
      <TopNav
        active={active}
        counts={counts}
        siteName={siteName}
        headerDate={headerDate}
      />
      <main className={"qj-wrap"}>{children}</main>
      <BottomNav active={active} />
    </div>
  );
}
