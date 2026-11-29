"use client";

import {
  useCallback,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { BlockRenderer } from "./BlockRenderer";
import { TravelSlotPanel } from "./TravelSlotPanel";
import {
  parseTravelModel,
  travelSlotView,
} from "./parseTravelModel";
import type { TravelViewModel } from "./travelModel";
import {
  TRAVEL_TABS,
  type TravelTabId,
} from "./travelTheme";
import type { DashboardSectionPublic } from "@/lib/dashboard/types";

/**
 * 旅行看板方案 C：左侧行程列表 + 顶栏九页签。
 * 移动端侧栏收成横向滚动条。金额/字段只来自 model。
 */
export function TravelSection({
  model: modelProp,
  section,
  sampleMode = false,
  initialTripId,
  initialTab = "overview",
  now,
}: {
  /** 预解析模型；与 section 二选一（优先 model）。 */
  model?: TravelViewModel;
  section?: DashboardSectionPublic;
  sampleMode?: boolean;
  initialTripId?: string;
  initialTab?: TravelTabId;
  now?: Date;
}) {
  const model = modelProp ?? (section ? parseTravelModel(section) : { trips: [], extras: [] });
  const trips = model.trips;
  const firstTripId = trips[0]?.id;
  const [tripId, setTripId] = useState(
    initialTripId && trips.some((t) => t.id === initialTripId)
      ? initialTripId
      : firstTripId,
  );
  const [tab, setTab] = useState<TravelTabId>(initialTab);
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tripRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeTrip =
    trips.find((t) => t.id === tripId) ?? trips[0] ?? undefined;

  const selectTab = useCallback((id: TravelTabId) => {
    setTab(id);
  }, []);

  const onTabKeyDown = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
      const last = TRAVEL_TABS.length - 1;
      let next = index;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        next = index === last ? 0 : index + 1;
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        next = index === 0 ? last : index - 1;
      } else if (e.key === "Home") {
        e.preventDefault();
        next = 0;
      } else if (e.key === "End") {
        e.preventDefault();
        next = last;
      } else {
        return;
      }
      const id = TRAVEL_TABS[next]!.id;
      setTab(id);
      tabRefs.current[next]?.focus();
    },
    [],
  );

  const onTripKeyDown = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (trips.length === 0) return;
      const last = trips.length - 1;
      let next = index;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") {
        e.preventDefault();
        next = index === last ? 0 : index + 1;
      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        next = index === 0 ? last : index - 1;
      } else if (e.key === "Home") {
        e.preventDefault();
        next = 0;
      } else if (e.key === "End") {
        e.preventDefault();
        next = last;
      } else {
        return;
      }
      setTripId(trips[next]!.id);
      tripRefs.current[next]?.focus();
    },
    [trips],
  );

  if (trips.length === 0 && model.extras.length === 0) {
    return (
      <div className={"k-travel"}>
        <header className={"k-travelHead"}>
          <h2 className={"k-travelTitle"}>旅行</h2>
        </header>
        <p className={"k-travelMuted"} role="status">
          暂无旅行内容
        </p>
      </div>
    );
  }

  return (
    <div className={"k-travel"}>
      <header className={"k-travelHead"}>
        <h2 className={"k-travelTitle"}>旅行</h2>
        {sampleMode ? (
          <span className={"chip chipSample"}>示意数据 FAKE</span>
        ) : null}
      </header>

      {sampleMode ? (
        <div className={"banner"} role="note">
          <b>示意数据 FAKE</b>
          此页所有数字、日期均为设计稿占位，不是真实数据。
        </div>
      ) : null}

      <div className={"k-travelLayout"}>
        {trips.length > 0 ? (
          <nav className={"k-travelSidebar"} aria-label="行程列表">
            <p className={"k-travelSidebarLabel"}>行程</p>
            <div
              role="tablist"
              aria-label="选择行程"
              aria-orientation="vertical"
              className={"k-travelTripList"}
            >
              {trips.map((t, i) => {
                const selected = activeTrip?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`${baseId}-trip-${t.id}`}
                    aria-selected={selected}
                    aria-controls={`${baseId}-main`}
                    tabIndex={selected ? 0 : -1}
                    className={selected ? "k-travelTrip on" : "k-travelTrip"}
                    ref={(el) => {
                      tripRefs.current[i] = el;
                    }}
                    onClick={() => setTripId(t.id)}
                    onKeyDown={(e) => onTripKeyDown(e, i)}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </nav>
        ) : null}

        <div className={"k-travelMain"} id={`${baseId}-main`}>
          {trips.length > 0 ? (
            <>
              <nav className={"qj-subnav k-travelTabs"} aria-label="本页栏目">
                <div
                  role="tablist"
                  aria-label="旅行看板栏目"
                  className={"qj-subnavTabs"}
                >
                  {TRAVEL_TABS.map((t, i) => {
                    const selected = tab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        id={`${baseId}-tab-${t.id}`}
                        aria-selected={selected}
                        aria-controls={`${baseId}-panel-${t.id}`}
                        tabIndex={selected ? 0 : -1}
                        className={selected ? "qj-tab on" : "qj-tab"}
                        ref={(el) => {
                          tabRefs.current[i] = el;
                        }}
                        onClick={() => selectTab(t.id)}
                        onKeyDown={(e) => onTabKeyDown(e, i)}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </nav>

              {TRAVEL_TABS.map((t) => {
                const selected = tab === t.id;
                return (
                  <div
                    key={t.id}
                    role="tabpanel"
                    id={`${baseId}-panel-${t.id}`}
                    aria-labelledby={`${baseId}-tab-${t.id}`}
                    hidden={!selected}
                    className={"k-travelTabPanel"}
                  >
                    {selected ? (
                      <TravelSlotPanel
                        slot={t.id}
                        view={travelSlotView(activeTrip, t.id)}
                        now={now}
                      />
                    ) : null}
                  </div>
                );
              })}
            </>
          ) : null}

          {model.extras.length > 0 ? (
            <div className={"k-travelExtras"} aria-label="其他区块">
              {model.extras.map((block) => (
                <BlockRenderer key={block.id} block={block} />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
