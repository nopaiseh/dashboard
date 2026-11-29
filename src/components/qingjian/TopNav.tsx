"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { NopaisehWordmarkSimple } from "@/components/brand";
import type { Counts } from "@/lib/read";
import {
  formatHeaderDateParts,
  type HeaderDateParts,
} from "@/lib/ui/format";
import { NAV_TABS, type NavTabId } from "@/lib/ui/labels";
import { AccountMenu, nextMenuIndex } from "./AccountMenu";
import { AddDevicePanel } from "./AddDevicePanel";

const PRIMARY_MOBILE = new Set(["today", "pending", "todo", "waiting"]);

function countFor(id: NavTabId, counts: Counts | null): number | null {
  if (!counts) return null;
  switch (id) {
    case "pending":
      return counts.approval;
    case "todo":
      return counts.todo;
    case "waiting":
      return counts.waiting;
    case "held":
      return counts.held;
    default:
      return null;
  }
}

export function TopNav({
  active,
  counts,
  siteName,
  headerDate: headerDateProp,
}: {
  active: NavTabId;
  counts: Counts | null;
  siteName: string;
  headerDate?: HeaderDateParts;
}) {
  const [open, setOpen] = useState(false);
  const [addDeviceOpen, setAddDeviceOpen] = useState(false);
  const [addDeviceKey, setAddDeviceKey] = useState(0);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const secondaryActive = !PRIMARY_MOBILE.has(active);
  const headerDate = headerDateProp ?? formatHeaderDateParts();

  useEffect(() => {
    if (!open) return;
    const firstItem = moreMenuRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]',
    );
    queueMicrotask(() => firstItem?.focus());
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        queueMicrotask(() => moreBtnRef.current?.focus());
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function onMoreMenuKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      moreMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        [],
    );
    if (items.length === 0) return;
    if (
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      e.key === "Home" ||
      e.key === "End"
    ) {
      e.preventDefault();
      const current = items.findIndex((el) => el === document.activeElement);
      const next = nextMenuIndex(Math.max(0, current), e.key, items.length);
      items[next]?.focus();
    }
  }

  function openAddDevice() {
    setOpen(false);
    setAddDeviceKey((k) => k + 1);
    setAddDeviceOpen(true);
  }

  return (
    <header className={"qj-top"}>
      <div className={"qj-brandRow"}>
        <Link href="/" className={"qj-brand"} aria-label="nopaiseh">
          <NopaisehWordmarkSimple
            className="qj-wordmarkSimple"
            title="nopaiseh"
          />
          <span className="qj-visuallyHidden">{siteName || "nopaiseh"}</span>
        </Link>
        <div className={"qj-brandTrailing"}>
          <div
            className={"qj-meta"}
            aria-label={`${headerDate.date} ${headerDate.weekday} · ${headerDate.location}`}
          >
            <span className={"qj-metaDate"}>{headerDate.date}</span>
            <span className={"qj-metaRest"}>
              {" "}
              {headerDate.weekday} · {headerDate.location}
            </span>
          </div>
          <AccountMenu />
        </div>
      </div>
      <nav className={`${"qj-tabs"} ${"qj-desktopTabs"}`} aria-label="栏目">
        {NAV_TABS.map((tab) => {
          const n = countFor(tab.id, counts);
          const on = tab.id === active;
          const mobileHidden = !PRIMARY_MOBILE.has(tab.id);
          return (
            <Link
              key={tab.id}
              href={tab.href}
              className={[
                "qj-tab",
                on ? "qj-tabOn" : "",
                mobileHidden ? "qj-desktopOnly" : "",
                !tab.primary ? "qj-tabSec" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-current={on ? "page" : undefined}
            >
              {tab.label}
              {n != null && n > 0 ? (
                <span className={"qj-tabN"}>{n}</span>
              ) : null}
            </Link>
          );
        })}
        <button
          type="button"
          className={`${"qj-tab"} ${"qj-tabSec"} ${"qj-desktopOnly"} ${"qj-addDeviceTab"}`}
          aria-label="添加新设备"
          onClick={openAddDevice}
        >
          添加新设备
        </button>
        <div className={`${"qj-moreWrap"} ${"qj-mobileOnly"}`} ref={wrapRef}>
          <button
            ref={moreBtnRef}
            type="button"
            className={`${"qj-moreBtn"} ${secondaryActive ? "qj-moreBtnOn" : ""}`}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onClick={() => setOpen((v) => !v)}
          >
            更多
          </button>
          {open ? (
            <div
              ref={moreMenuRef}
              id={menuId}
              className={"qj-moreMenu"}
              role="menu"
              onKeyDown={onMoreMenuKeyDown}
            >
              {NAV_TABS.filter((t) => !PRIMARY_MOBILE.has(t.id)).map((tab) => {
                const n = countFor(tab.id, counts);
                const on = tab.id === active;
                return (
                  <Link
                    key={tab.id}
                    href={tab.href}
                    role="menuitem"
                    className={`${"qj-moreLink"} ${on ? "qj-moreLinkOn" : ""}`}
                    onClick={() => setOpen(false)}
                  >
                    {tab.label}
                    {n != null && n > 0 ? ` ${n}` : ""}
                  </Link>
                );
              })}
              <button
                type="button"
                role="menuitem"
                className={"qj-moreLink"}
                aria-label="添加新设备"
                onClick={openAddDevice}
              >
                添加新设备
              </button>
            </div>
          ) : null}
        </div>
      </nav>
      <AddDevicePanel
        key={addDeviceKey}
        open={addDeviceOpen}
        onClose={() => setAddDeviceOpen(false)}
      />
    </header>
  );
}
