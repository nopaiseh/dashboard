import { afterEach, describe, expect, it } from "vitest";
import {
  decryptCalendarEvent,
  encryptCalendarNotes,
  encryptCalendarTitle,
} from "@/lib/calendar/crypto";
import type { CalendarEventRow } from "@/lib/calendar/types";
import { setFieldDecryptFailureReporter } from "@/lib/crypto/fields";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

afterEach(() => {
  setFieldDecryptFailureReporter(null);
});

describe("calendar field crypto", () => {
  it("round-trips title and notes", () => {
    const title = encryptCalendarTitle(ID, "对账");
    const notes = encryptCalendarNotes(ID, "备注内容");
    const row: CalendarEventRow = {
      id: ID,
      title,
      notes,
      starts_at: "2026-12-10T10:00:00.000Z",
      ends_at: null,
      all_day: false,
      agent_id: null,
      actor_type: "user",
      category: null,
      created_at: "2026-12-05T00:00:00.000Z",
      updated_at: "2026-12-05T00:00:00.000Z",
      deleted_at: null,
    };
    const pub = decryptCalendarEvent(row);
    expect(pub.title).toBe("对账");
    expect(pub.notes).toBe("备注内容");
    expect(pub.decrypt_failed).toBeUndefined();
  });

  it("reports notes column and keeps title when only notes fail", () => {
    const reports: Array<{ column: string }> = [];
    setFieldDecryptFailureReporter((info) => {
      reports.push({ column: String(info.column) });
    });

    const title = encryptCalendarTitle(ID, "完好标题");
    // Valid envelope shape encrypted under the wrong AAD column → auth failure.
    const notesCipher = encryptCalendarTitle(ID, "坏备注");
    const row: CalendarEventRow = {
      id: ID,
      title,
      notes: notesCipher,
      starts_at: "2026-12-10T10:00:00.000Z",
      ends_at: null,
      all_day: false,
      agent_id: null,
      actor_type: "user",
      category: null,
      created_at: "2026-12-05T00:00:00.000Z",
      updated_at: "2026-12-05T00:00:00.000Z",
      deleted_at: null,
    };
    const pub = decryptCalendarEvent(row);
    expect(pub.title).toBe("完好标题");
    expect(pub.notes).toBe("");
    expect(pub.decrypt_failed).toBe(true);
    expect(reports.some((r) => r.column === "notes")).toBe(true);
    expect(reports.some((r) => r.column === "title")).toBe(false);
  });
});
