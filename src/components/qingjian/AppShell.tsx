import type { Counts } from "@/lib/read";
import type { NavTabId } from "@/lib/ui/labels";
import { BottomNav } from "./BottomNav";
import { SessionIdleGuard } from "./SessionIdleGuard";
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
  return (
    <div className={"qj-app"}>
      <TopNav active={active} counts={counts} siteName={siteName} />
      <main className={"qj-wrap"}>{children}</main>
      <BottomNav active={active} />
      <SessionIdleGuard />
    </div>
  );
}
