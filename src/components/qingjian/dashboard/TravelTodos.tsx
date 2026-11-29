import { EmptyBlock } from "./EmptyBlock";
import { formatTravelDate } from "./travelFormat";
import type { TravelTodosData } from "./travelModel";
import { TRAVEL_TODO_KIND_LABELS } from "./travelTheme";

export function TravelTodos({ data }: { data: TravelTodosData }) {
  if (data.items.length === 0) {
    return (
      <EmptyBlock
        title={data.title}
        message={data.empty_text ?? "暂无待办"}
      />
    );
  }

  return (
    <article className={"k-travelPanel"} aria-label="待办">
      {data.title ? <h3 className={"k-travelPanelTitle"}>{data.title}</h3> : null}
      <ul className={"k-travelTodoList"}>
        {data.items.map((item, i) => (
          <li
            key={`${item.title}-${i}`}
            className={item.done ? "k-travelTodo done" : "k-travelTodo"}
          >
            <span
              className={"k-travelTodoMark"}
              aria-label={item.done ? "已完成" : "未完成"}
            >
              {item.done ? "✓" : "○"}
            </span>
            <div>
              <div className={"k-travelCardHead"}>
                <strong>{item.title}</strong>
                <span className={"chip chipNeutral"}>
                  {TRAVEL_TODO_KIND_LABELS[item.kind]}
                </span>
              </div>
              {item.due ? (
                <p className={"k-travelMeta"}>截止 {formatTravelDate(item.due)}</p>
              ) : null}
              {item.note ? <p className={"k-travelNote"}>{item.note}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}
