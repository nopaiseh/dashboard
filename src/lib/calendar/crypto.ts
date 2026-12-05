import "server-only";

import {
  decryptField,
  encryptField,
  FieldEncryptionConfigError,
  FieldEncryptionError,
  reportFieldDecryptFailure,
} from "@/lib/crypto/fields";
import type { CalendarEventPublic, CalendarEventRow } from "./types";

const ENTITY = "calendar_events";
const PLACEHOLDER_TITLE = "（无法解密）";

export function encryptCalendarTitle(id: string, title: string): string {
  return encryptField(title, {
    itemId: id,
    column: "title",
    entity: ENTITY,
  });
}

export function encryptCalendarNotes(id: string, notes: string): string {
  if (!notes) return "";
  return encryptField(notes, {
    itemId: id,
    column: "notes",
    entity: ENTITY,
  });
}

function decryptCode(err: unknown): string {
  return err instanceof FieldEncryptionError
    ? err.code
    : "field_decrypt_failed";
}

export function decryptCalendarEvent(
  row: CalendarEventRow,
): CalendarEventPublic {
  let title: string;
  let titleFailed = false;
  try {
    title = decryptField(row.title, {
      itemId: row.id,
      column: "title",
      entity: ENTITY,
    });
  } catch (err) {
    if (err instanceof FieldEncryptionConfigError) throw err;
    reportFieldDecryptFailure({
      itemId: row.id,
      column: "title",
      code: decryptCode(err),
    });
    title = PLACEHOLDER_TITLE;
    titleFailed = true;
  }

  let notes = "";
  let notesFailed = false;
  if (row.notes !== "") {
    try {
      notes = decryptField(row.notes, {
        itemId: row.id,
        column: "notes",
        entity: ENTITY,
      });
    } catch (err) {
      if (err instanceof FieldEncryptionConfigError) throw err;
      reportFieldDecryptFailure({
        itemId: row.id,
        column: "notes",
        code: decryptCode(err),
      });
      notes = "";
      notesFailed = true;
    }
  }

  return {
    id: row.id,
    title,
    notes,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    all_day: row.all_day,
    agent_id: row.agent_id,
    actor_type: row.actor_type,
    category: row.category,
    created_at: row.created_at,
    updated_at: row.updated_at,
    decrypt_failed: titleFailed || notesFailed ? true : undefined,
  };
}
