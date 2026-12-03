import { agentSealChar } from "@/lib/agent-role-style";

/**
 * Round seal glyph + optional sort_order badge (sort_order > 8).
 * Parent supplies data-accent / data-state for colours (CSP: no inline styles).
 */
export function AgentSealAvatar({
  name,
  sortOrder,
  large = false,
}: {
  name: string;
  sortOrder: number | null | undefined;
  large?: boolean;
}) {
  const seal = agentSealChar(name);
  const showBadge =
    sortOrder != null && Number.isFinite(sortOrder) && sortOrder > 8;
  const order = showBadge ? Math.trunc(sortOrder) : null;

  return (
    <span className={"qj-sealAvatarWrap"}>
      <span
        className={
          large
            ? `${"qj-sealAvatar"} ${"qj-sealAvatarLg"}`
            : "qj-sealAvatar"
        }
        aria-hidden="true"
      >
        {seal}
      </span>
      {order != null ? (
        <span
          className={"qj-sealBadge"}
          data-badge={order}
          aria-label={`第 ${order} 位`}
        >
          {order}
        </span>
      ) : null}
    </span>
  );
}
