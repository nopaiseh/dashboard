import Link from "next/link";
import type { DashboardSectionPublic } from "@/lib/dashboard/types";
import {
  OVERVIEW_EMPTY_HINT,
  OVERVIEW_EMPTY_TITLE,
  OVERVIEW_PAGE_TITLE,
  buildBoardCards,
  type AgentDisplay,
} from "./dashboard/boardSummary";

export function DashboardOverview({
  sections,
  agents = [],
  now,
}: {
  sections: DashboardSectionPublic[];
  agents?: AgentDisplay[];
  now?: Date;
}) {
  const cards = buildBoardCards(sections, now ?? new Date(), agents);

  return (
    <div className={"qj-boardOverview"}>
      <header className={"qj-pageTitleRow"}>
        <h1>{OVERVIEW_PAGE_TITLE}</h1>
      </header>

      {cards.length === 0 ? (
        <div className={"qj-dashPageEmpty"} role="status">
          <p>
            <strong>{OVERVIEW_EMPTY_TITLE}</strong>
          </p>
          <p className={"qj-boardEmptyHint"}>{OVERVIEW_EMPTY_HINT}</p>
        </div>
      ) : (
        <ul className={"qj-boardGrid"}>
          {cards.map((card) => (
            <li key={card.category} className={"qj-boardGridItem"}>
              <Link
                href={card.href}
                className={"qj-boardCard"}
                data-ag={card.owner?.ag || undefined}
              >
                <span className={"qj-boardCardAccent"} aria-hidden="true" />
                <div className={"qj-boardCardTop"}>
                  <h2 className={"qj-boardCardTitle"}>{card.name}</h2>
                  {card.owner ? (
                    <span
                      className={"qj-boardCardOwner"}
                      title={card.owner.name}
                    >
                      <span className={"qj-boardCardSeal"} aria-hidden="true">
                        {card.owner.seal}
                      </span>
                      <span className={"qj-sr-only"}>{card.owner.name}</span>
                      {card.owner.extraCount > 0 ? (
                        <span className={"qj-boardCardPlus"}>
                          +{card.owner.extraCount}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </div>
                <p className={"qj-boardCardSummary"}>{card.summary}</p>
                {card.updatedLabel && card.summary !== card.updatedLabel ? (
                  <p className={"qj-boardCardMeta"}>
                    <time
                      dateTime={card.updatedIso}
                      title={card.updatedAbsolute}
                    >
                      {card.updatedLabel}
                    </time>
                    <span className={"qj-sr-only"}>
                      {card.updatedAbsolute}
                    </span>
                  </p>
                ) : card.updatedLabel ? (
                  <p className={"qj-boardCardMeta qj-sr-only"}>
                    <time dateTime={card.updatedIso}>
                      {card.updatedAbsolute || card.updatedLabel}
                    </time>
                  </p>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
