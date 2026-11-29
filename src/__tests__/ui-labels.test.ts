import { describe, expect, it } from "vitest";
import {
  ACTION_LABELS,
  IDLE_GOT_IT_LABEL,
  IDLE_LOGIN_HINT,
  IDLE_TIMEOUT_BODY_ABSOLUTE,
  IDLE_TIMEOUT_TITLE,
  INVALIDATED_APPROVAL_LABEL,
  KIND_LABELS,
  LOCKOUT_MESSAGE,
  LOGOUT_FAILED,
  LOGOUT_LABEL,
  NAV_TABS,
  STATUS_LABELS,
} from "@/lib/ui/labels";

describe("ui labels", () => {
  it("covers all status chips required by product notes", () => {
    expect(STATUS_LABELS.open).toBe("未处理");
    expect(STATUS_LABELS.approved).toBe("已批准");
    expect(STATUS_LABELS.rejected).toBe("已驳回");
    expect(STATUS_LABELS.replied).toBe("已回复");
    expect(STATUS_LABELS.done).toBe("已完成");
    expect(STATUS_LABELS.withdrawn).toBe("已撤回");
  });

  it("keeps nav order for Qingjian Today", () => {
    expect(NAV_TABS.map((t) => t.id)).toEqual([
      "today",
      "pending",
      "todo",
      "waiting",
      "held",
      "agents",
    ]);
    expect(NAV_TABS.find((t) => t.id === "agents")?.label).toBe("专员");
    expect(NAV_TABS.find((t) => t.id === "agents")?.href).toBe("/agents");
    expect(NAV_TABS.map((t) => t.id)).not.toContain("settings");
    expect(NAV_TABS.map((t) => t.label)).not.toContain("令牌");
    expect(KIND_LABELS.approval).toBe("待批");
    expect(ACTION_LABELS.update).toBe("更新");
    expect(INVALIDATED_APPROVAL_LABEL).toContain("原批准已失效");
    expect(LOCKOUT_MESSAGE).toContain("15 分钟");
    expect(LOGOUT_LABEL).toBe("登出");
    expect(LOGOUT_FAILED).toMatch(/失败|重试/);
    expect(IDLE_TIMEOUT_TITLE).toContain("自动登出");
    expect(IDLE_LOGIN_HINT).toContain("30 分钟");
    expect(IDLE_TIMEOUT_BODY_ABSOLUTE).toMatch(/7 天/);
    expect(IDLE_GOT_IT_LABEL).toBe("知道了");
  });
});
