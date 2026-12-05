import { describe, expect, it } from "vitest";
import {
  agentAgAttr,
  agentColourToken,
  agentSealChar,
  defaultOwnerSlugForCategory,
} from "@/lib/agent-role-style";

describe("agent colour by slug", () => {
  it("maps roster slugs to fixed colour tokens", () => {
    expect(agentColourToken("shen-qingci")).toBe("white");
    expect(agentColourToken("ji-anlan")).toBe("blue");
    expect(agentColourToken("lu-yunshu")).toBe("yellow");
    expect(agentColourToken("bai-zhining")).toBe("green");
    expect(agentColourToken("gu-mingzhao")).toBe("red");
    expect(agentColourToken("lin-xingyao")).toBe("purple");
    expect(agentColourToken("su-zhiwei")).toBe("orange");
    expect(agentColourToken("ye-shuying")).toBe("pink");
  });

  it("is case-insensitive and ignores sort_order", () => {
    expect(agentAgAttr("JI-ANLAN")).toBe("blue");
    expect(agentAgAttr("unknown-agent")).toBe("");
  });

  it("defaults category owners", () => {
    expect(defaultOwnerSlugForCategory("cpf")).toBe("ji-anlan");
    expect(defaultOwnerSlugForCategory("bank")).toBe("ji-anlan");
    expect(defaultOwnerSlugForCategory("subscription")).toBe("ji-anlan");
    expect(defaultOwnerSlugForCategory("travel")).toBe("shen-qingci");
    expect(defaultOwnerSlugForCategory("home")).toBeNull();
  });

  it("picks seal char from CJK name", () => {
    expect(agentSealChar("沈清辞")).toBe("辞");
    expect(agentSealChar("")).toBe("专");
  });
});
