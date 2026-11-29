import { EmptyBlock } from "./EmptyBlock";
import { formatTravelMoney } from "./travelFormat";
import type { TravelBudgetData } from "./travelModel";

export function TravelBudget({ data }: { data: TravelBudgetData }) {
  if (data.empty_text && data.estimate === undefined) {
    return <EmptyBlock title={data.title} message={data.empty_text} />;
  }

  return (
    <article className={"k-travelPanel"} aria-label="预算">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}
      <dl className={"k-travelBudgetGrid"}>
        <div>
          <dt>预估</dt>
          <dd>{formatTravelMoney(data.estimate, data.currency, 0)}</dd>
        </div>
        {data.actual !== undefined ? (
          <div>
            <dt>已花</dt>
            <dd>{formatTravelMoney(data.actual, data.currency, 0)}</dd>
          </div>
        ) : null}
        {data.per_person !== undefined ? (
          <div>
            <dt>人均</dt>
            <dd>{formatTravelMoney(data.per_person, data.currency, 0)}</dd>
          </div>
        ) : null}
      </dl>
      {data.note ? <p className={"k-travelNote"}>{data.note}</p> : null}
    </article>
  );
}
