import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_COLOUR_TOKENS } from "@/lib/agent-role-style";

/** Relative luminance (sRGB), WCAG 2.x. */
function relativeLuminance(hex: string): number {
  const raw = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) {
    throw new Error(`expected #rrggbb, got ${hex}`);
  }
  const channels = [0, 2, 4].map((i) => {
    const c = parseInt(raw.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrastRatio(fg: string, bg: string): number {
  const L1 = relativeLuminance(fg);
  const L2 = relativeLuminance(bg);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Mix hex colour into white at `amount` (0–1), matching color-mix(in srgb, c amount%, white). */
function mixIntoWhite(hex: string, amount: number): string {
  const raw = hex.replace("#", "");
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const mix = (c: number) =>
    Math.round(c * amount + 255 * (1 - amount))
      .toString(16)
      .padStart(2, "0");
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

type AgVars = { ag: string; outline: string; ink: string };

/**
 * Parse light-mode --qj-ag / --qj-ag-outline / --qj-ag-ink from qingjian.css
 * for each data-ag token (block before prefers-color-scheme: dark).
 */
function parseLightAgentColours(css: string): Record<string, AgVars> {
  const marker = "/* —— 专员印章卡";
  const start = css.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const dark = css.indexOf("@media (prefers-color-scheme: dark)", start);
  expect(dark).toBeGreaterThan(start);
  const lightSection = css.slice(start, dark);

  const out: Record<string, AgVars> = {};
  for (const token of AGENT_COLOUR_TOKENS) {
    const re = new RegExp(
      String.raw`\[data-ag="${token}"\][^{]*\{([^}]*)\}`,
      "m",
    );
    const m = lightSection.match(re);
    expect(m, `missing light block for data-ag=${token}`).toBeTruthy();
    const body = m![1]!;
    const ag = body.match(/--qj-ag:\s*(#[0-9a-fA-F]{6})\s*;/)?.[1];
    const outline =
      body.match(/--qj-ag-outline:\s*(#[0-9a-fA-F]{6})\s*;/)?.[1] ?? ag;
    const ink = body.match(/--qj-ag-ink:\s*(#[0-9a-fA-F]{6})\s*;/)?.[1] ?? ag;
    expect(ag, `--qj-ag for ${token}`).toBeTruthy();
    expect(outline, `--qj-ag-outline for ${token}`).toBeTruthy();
    expect(ink, `--qj-ag-ink for ${token}`).toBeTruthy();
    out[token] = { ag: ag!, outline: outline!, ink: ink! };
  }
  return out;
}

const EXPECTED_LIGHT: Record<string, AgVars> = {
  white: { ag: "#f7f8f7", outline: "#5f6b65", ink: "#1a1a1a" },
  blue: { ag: "#1f5fbf", outline: "#1f5fbf", ink: "#1f5fbf" },
  yellow: { ag: "#f0c020", outline: "#8a6a00", ink: "#8a6a00" },
  green: { ag: "#2a8a4a", outline: "#2a8a4a", ink: "#217a3f" },
  red: { ag: "#c62d2d", outline: "#c62d2d", ink: "#c62d2d" },
  purple: { ag: "#7b3fb5", outline: "#7b3fb5", ink: "#7b3fb5" },
  orange: { ag: "#ee7d22", outline: "#ad540d", ink: "#ad540d" },
  pink: { ag: "#ec6fae", outline: "#ce1b76", ink: "#ce1b76" },
  owner: { ag: "#2d5a47", outline: "#2d5a47", ink: "#2d5a47" },
};

describe("Option A light-mode agent colour contrast", () => {
  const cssPath = resolve(
    process.cwd(),
    "src/components/qingjian/qingjian.css",
  );
  const css = readFileSync(cssPath, "utf8");
  const parsed = parseLightAgentColours(css);

  it("matches approved Option A light tokens (swatch unchanged + outline/ink)", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      expect(parsed[token], token).toEqual(EXPECTED_LIGHT[token]);
    }
  });

  it("ink ≥4.5:1 on white and on seal soft tint (swatch 12% into white)", () => {
    const rows: {
      token: string;
      ink: string;
      onWhite: number;
      onSoft: number;
    }[] = [];
    for (const token of AGENT_COLOUR_TOKENS) {
      const { ag, ink } = parsed[token]!;
      const soft = mixIntoWhite(ag, 0.12);
      const onWhite = contrastRatio(ink, "#ffffff");
      const onSoft = contrastRatio(ink, soft);
      rows.push({
        token,
        ink,
        onWhite: Number(onWhite.toFixed(2)),
        onSoft: Number(onSoft.toFixed(2)),
      });
      expect(onWhite, `${token} ink on white`).toBeGreaterThanOrEqual(4.5);
      expect(onSoft, `${token} ink on soft tint`).toBeGreaterThanOrEqual(4.5);
    }
    // Useful when a failure dumps the table in the assertion context.
    expect(rows.length).toBe(AGENT_COLOUR_TOKENS.length);
  });

  it("outline ≥3:1 on white", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      const { outline } = parsed[token]!;
      const ratio = contrastRatio(outline, "#ffffff");
      expect(ratio, `${token} outline on white (${ratio.toFixed(2)})`).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it("dashboard accent / seal outline consumers use outline fallback", () => {
    expect(css).toMatch(
      /\.qj-boardCardAccent\s*\{[\s\S]*?background:\s*var\(--qj-ag-outline,\s*var\(--qj-ag\)\)/,
    );
    expect(css).toMatch(
      /\.qj-sealCardAccent\s*\{[\s\S]*?background:\s*var\(--qj-ag-outline,\s*var\(--qj-ag\)\)/,
    );
    expect(css).toMatch(
      /\.qj-boardCardSeal\s*\{[\s\S]*?border:\s*1\.5px\s+solid\s+var\(--qj-ag-outline,\s*var\(--qj-ag\)\)/,
    );
    expect(css).toMatch(/\.qj-sealRole\s*\{[\s\S]*?color:\s*var\(--qj-ag-ink\)/);
    expect(css).toMatch(
      /\.qj-agentBannerRole\s*\{[\s\S]*?color:\s*var\(--qj-ag-ink\)/,
    );
    expect(css).toMatch(
      /\.qj-calMonthChip\s*\{[\s\S]*?color:\s*var\(--qj-ag-ink\)/,
    );
  });
});

describe("M1 mobile month calendar CSS", () => {
  const cssPath = resolve(
    process.cwd(),
    "src/components/qingjian/qingjian.css",
  );
  const css = readFileSync(cssPath, "utf8");

  it("raises mobile cell min-height and shows truncated title without seal glyph", () => {
    const mobile = css.match(
      /\/\* M1:[\s\S]*?@media \(max-width: 639px\) \{([\s\S]*?)\n\}/,
    );
    expect(mobile, "M1 mobile block").toBeTruthy();
    const body = mobile![1]!;
    expect(body).toMatch(
      /\.qj-calMonthCell\s*\{[\s\S]*?min-height:\s*3\.5rem/,
    );
    expect(body).toMatch(/\.qj-calMonthChip\s*\{[\s\S]*?font-size:\s*0\.6rem/);
    expect(body).toMatch(
      /\.qj-calMonthChip\s*>\s*span\[aria-hidden\]\s*\{[\s\S]*?display:\s*none/,
    );
  });

  it("bumps HomeCalendar weekday labels to 0.8125rem", () => {
    expect(css).toMatch(
      /\.qj-homeCalDow\s*\{[\s\S]*?font-size:\s*0\.8125rem/,
    );
  });
});
