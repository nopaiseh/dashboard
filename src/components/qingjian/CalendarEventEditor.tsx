"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * Compact owner add-event form (session only; no passkey step-up).
 * Edit/delete of existing rows is on /calendar for space reasons on home.
 */
export function CalendarEventEditor({
  mode = "create",
  eventId,
  initial,
}: {
  mode?: "create" | "edit";
  eventId?: string;
  initial?: {
    title: string;
    notes: string;
    starts_at: string;
    ends_at: string;
    all_day: boolean;
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [startsAt, setStartsAt] = useState(
    initial?.starts_at
      ? toLocalInput(initial.starts_at)
      : toLocalInput(new Date().toISOString()),
  );
  const [endsAt, setEndsAt] = useState(
    initial?.ends_at ? toLocalInput(initial.ends_at) : "",
  );
  const [allDay, setAllDay] = useState(initial?.all_day ?? false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const payload = {
      title: title.trim(),
      notes: notes.trim() || undefined,
      starts_at: fromLocalInput(startsAt),
      ends_at: endsAt ? fromLocalInput(endsAt) : null,
      all_day: allDay,
    };
    const url =
      mode === "edit" && eventId
        ? `/api/owner/calendar/events/${eventId}`
        : "/api/owner/calendar/events";
    const method = mode === "edit" ? "PATCH" : "POST";
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(body?.error ?? "保存失败");
        return;
      }
      if (mode === "create") {
        setTitle("");
        setNotes("");
        setOpen(false);
      }
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setError("网络错误");
    }
  }

  async function remove() {
    if (!eventId) return;
    if (!window.confirm("删除这个日程？")) return;
    setError("");
    try {
      const res = await fetch(`/api/owner/calendar/events/${eventId}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(body?.error ?? "删除失败");
        return;
      }
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setError("网络错误");
    }
  }

  if (!open) {
    return (
      <p className={"qj-homeCalActions"}>
        <button
          type="button"
          className={`${"qj-btn"} ${"qj-btnGhost"} ${"qj-btnCompact"}`}
          onClick={() => setOpen(true)}
        >
          {mode === "edit" ? "编辑" : "添加日程"}
        </button>
      </p>
    );
  }

  return (
    <form className={"qj-calEditor"} onSubmit={(e) => void submit(e)}>
      <h3 className={"qj-calEditorTitle"}>
        {mode === "edit" ? "编辑日程" : "添加日程"}
      </h3>
      <label className={"qj-calField"}>
        <span>标题</span>
        <input
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoComplete="off"
        />
      </label>
      <label className={"qj-calField"}>
        <span>备注</span>
        <textarea
          maxLength={10_000}
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <label className={"qj-calField"}>
        <span>开始</span>
        <input
          type="datetime-local"
          required
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
        />
      </label>
      <label className={"qj-calField"}>
        <span>结束（可选）</span>
        <input
          type="datetime-local"
          value={endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
        />
      </label>
      <label className={"qj-calCheck"}>
        <input
          type="checkbox"
          checked={allDay}
          onChange={(e) => setAllDay(e.target.checked)}
        />
        <span>全天</span>
      </label>
      {error ? (
        <p className={"qj-calEditorError"} role="alert">
          {error}
        </p>
      ) : null}
      <div className={"qj-calEditorActions"}>
        <button
          type="submit"
          className={`${"qj-btn"} ${"qj-btnPrimary"} ${"qj-btnCompact"}`}
          disabled={pending}
        >
          保存
        </button>
        {mode === "create" ? (
          <button
            type="button"
            className={`${"qj-btn"} ${"qj-btnGhost"} ${"qj-btnCompact"}`}
            onClick={() => setOpen(false)}
          >
            取消
          </button>
        ) : (
          <button
            type="button"
            className={`${"qj-btn"} ${"qj-btnGhost"} ${"qj-btnCompact"}`}
            onClick={() => void remove()}
            disabled={pending}
          >
            删除
          </button>
        )}
      </div>
    </form>
  );
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(local: string): string {
  const d = new Date(local);
  return d.toISOString();
}
