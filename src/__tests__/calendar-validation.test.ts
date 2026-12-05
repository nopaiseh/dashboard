import { describe, expect, it } from "vitest";
import {
  createCalendarEventSchema,
  patchCalendarEventSchema,
} from "@/lib/validation";

describe("calendar event zod schemas", () => {
  const base = {
    title: "会议",
    starts_at: "2026-12-10T10:00:00.000Z",
  };

  it("accepts valid create payloads and normalizes category", () => {
    const parsed = createCalendarEventSchema.safeParse({
      ...base,
      category: " Bank ",
      notes: "x".repeat(10_000),
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.category).toBe("bank");
    }
  });

  it("rejects oversized title/notes and bad category", () => {
    expect(
      createCalendarEventSchema.safeParse({
        ...base,
        title: "t".repeat(201),
      }).success,
    ).toBe(false);
    expect(
      createCalendarEventSchema.safeParse({
        ...base,
        notes: "n".repeat(10_001),
      }).success,
    ).toBe(false);
    expect(
      createCalendarEventSchema.safeParse({
        ...base,
        category: "CPF!",
      }).success,
    ).toBe(false);
    expect(
      createCalendarEventSchema.safeParse({
        ...base,
        category: "Has Space",
      }).success,
    ).toBe(false);
  });

  it("rejects ends_at before starts_at and span > 366 days", () => {
    expect(
      createCalendarEventSchema.safeParse({
        ...base,
        ends_at: "2026-12-10T09:00:00.000Z",
      }).success,
    ).toBe(false);
    expect(
      createCalendarEventSchema.safeParse({
        ...base,
        ends_at: "2028-01-01T10:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("rejects empty patch and unknown keys (.strict)", () => {
    expect(patchCalendarEventSchema.safeParse({}).success).toBe(false);
    expect(
      patchCalendarEventSchema.safeParse({ title: "x", extra: 1 }).success,
    ).toBe(false);
  });

  it("allows clearing category with null", () => {
    const parsed = patchCalendarEventSchema.safeParse({ category: null });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.category).toBeNull();
  });
});
