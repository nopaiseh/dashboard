import type { ActorType } from "@/lib/types";

export interface CalendarEventRow {
  id: string;
  title: string;
  notes: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  agent_id: string | null;
  actor_type: ActorType;
  category: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** Decrypted event for owner UI / API responses. */
export interface CalendarEventPublic {
  id: string;
  title: string;
  notes: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  agent_id: string | null;
  actor_type: ActorType;
  category: string | null;
  created_at: string;
  updated_at: string;
  /** Present when decrypt failed; title/notes are placeholders. */
  decrypt_failed?: boolean;
  /** Joined agent display (owner reads). */
  agent_name?: string | null;
  agent_slug?: string | null;
}

export const CALENDAR_EVENT_COLUMNS =
  "id, title, notes, starts_at, ends_at, all_day, agent_id, actor_type, category, created_at, updated_at, deleted_at";

/** Soft cap for range reads (week/month). */
export const CALENDAR_READ_CAP = 300;
