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

export function decryptCalendarEvent(
  row: CalendarEventRow,
): CalendarEventPublic {
  try {
    const title = decryptField(row.title, {
      itemId: row.id,
      column: "title",
      entity: ENTITY,
    });
    const notes =
      row.notes === ""
        ? ""
        : decryptField(row.notes, {
            itemId: row.id,
            column: "notes",
            entity: ENTITY,
          });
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
    };
  } catch (err) {
    if (err instanceof FieldEncryptionConfigError) throw err;
    reportFieldDecryptFailure({
      itemId: row.id,
      column: "title",
      code:
        err instanceof FieldEncryptionError ? err.code : "field_decrypt_failed",
    });
    return {
      id: row.id,
      title: PLACEHOLDER_TITLE,
      notes: "",
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      all_day: row.all_day,
      agent_id: row.agent_id,
      actor_type: row.actor_type,
      category: row.category,
      created_at: row.created_at,
      updated_at: row.updated_at,
      decrypt_failed: true,
    };
  }
}
