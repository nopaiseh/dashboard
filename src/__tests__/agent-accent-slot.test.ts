import { describe, expect, it } from "vitest";
import { agentAccentSlot } from "@/lib/agent-role-style";

describe("agentAccentSlot", () => {
  it("maps sort_order to slot via ((sort_order - 1) % 8) + 1", () => {
    expect(agentAccentSlot(1, "ignored")).toBe(1);
    expect(agentAccentSlot(2, "ignored")).toBe(2);
    expect(agentAccentSlot(8, "ignored")).toBe(8);
    expect(agentAccentSlot(9, "ignored")).toBe(1);
    expect(agentAccentSlot(16, "ignored")).toBe(8);
    expect(agentAccentSlot(17, "ignored")).toBe(1);
  });

  it("uses positive modulo for sort_order <= 0", () => {
    expect(agentAccentSlot(0, "ignored")).toBe(8);
    expect(agentAccentSlot(-7, "ignored")).toBe(1);
  });

  it("falls back to stable id hash when sort_order is nullish", () => {
    const a = agentAccentSlot(null, "agent-aaa");
    const b = agentAccentSlot(undefined, "agent-aaa");
    const c = agentAccentSlot(null, "agent-bbb");
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(1);
    expect(a).toBeLessThanOrEqual(8);
    expect(c).toBeGreaterThanOrEqual(1);
    expect(c).toBeLessThanOrEqual(8);
    // Different ids should usually differ; assert stability + range only if same.
    expect(typeof c).toBe("number");
  });

  it("covers all eight slots across consecutive sort_order values", () => {
    const slots = [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
      agentAccentSlot(n, "x"),
    );
    expect(slots).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
