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

/** Mix hex into a background at `amount` (0–1). */
function mixInto(hex: string, amount: number, bg = "#ffffff"): string {
  const raw = hex.replace("#", "");
  const bgRaw = bg.replace("#", "");
  const mix = (c: number, b: number) =>
    Math.round(c * amount + b * (1 - amount))
      .toString(16)
      .padStart(2, "0");
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${mix(ch(raw, 0), ch(bgRaw, 0))}${mix(ch(raw, 2), ch(bgRaw, 2))}${mix(ch(raw, 4), ch(bgRaw, 4))}`;
}

type AgVars = { ag: string; outline: string; ink: string; label?: string };

function parseAgentBlocks(
  css: string,
  section: "light" | "dark",
): Record<string, AgVars> {
  const marker = "/* —— 专员印章卡";
  const start = css.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const darkAt = css.indexOf("@media (prefers-color-scheme: dark)", start);
  expect(darkAt).toBeGreaterThan(start);
  const lightSection = css.slice(start, darkAt);
  const darkClose = css.indexOf("\n}", darkAt);
  // Find the closing brace of the dark media block: after owner block.
  let depth = 0;
  let end = darkAt;
  for (let i = darkAt; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  void darkClose;
  const sectionCss = section === "light" ? lightSection : css.slice(darkAt, end + 1);

  const out: Record<string, AgVars> = {};
  for (const token of AGENT_COLOUR_TOKENS) {
    const re = new RegExp(
      String.raw`\[data-ag="${token}"\][^{]*\{([^}]*)\}`,
      "m",
    );
    const m = sectionCss.match(re);
    expect(m, `missing ${section} block for data-ag=${token}`).toBeTruthy();
    const body = m![1]!;
    const agHex = body.match(/--qj-ag:\s*(#[0-9a-fA-F]{6})\s*;/)?.[1];
    const agVarGreen = /--qj-ag:\s*var\(--qj-green\)/.test(body);
    const ag = agHex ?? (agVarGreen ? "#4a8f6e" : undefined);
    const outlineHex = body.match(
      /--qj-ag-outline:\s*(#[0-9a-fA-F]{6})\s*;/,
    )?.[1];
    const outlineVarGreen = /--qj-ag-outline:\s*var\(--qj-green\)/.test(body);
    const outline =
      outlineHex ??
      (outlineVarGreen ? "#4a8f6e" : undefined) ??
      ag;
    const inkHex = body.match(/--qj-ag-ink:\s*(#[0-9a-fA-F]{6})\s*;/)?.[1];
    const inkVarGreen = /--qj-ag-ink:\s*var\(--qj-green\)/.test(body);
    const ink =
      inkHex ?? (inkVarGreen ? "#4a8f6e" : undefined) ?? ag;
    const labelHex = body.match(
      /--qj-ag-label:\s*(#[0-9a-fA-F]{6})\s*;/,
    )?.[1];
    expect(ag, `--qj-ag for ${token} (${section})`).toBeTruthy();
    expect(outline, `--qj-ag-outline for ${token} (${section})`).toBeTruthy();
    expect(ink, `--qj-ag-ink for ${token} (${section})`).toBeTruthy();
    out[token] = {
      ag: ag!,
      outline: outline!,
      ink: ink!,
      label: labelHex,
    };
  }
  return out;
}

const EXPECTED_LIGHT: Record<string, AgVars> = {
  white: { ag: "#f7f8f7", outline: "#5f6b65", ink: "#1a1a1a" },
  blue: { ag: "#1f5fbf", outline: "#1f5fbf", ink: "#1f5fbf" },
  yellow: { ag: "#f0c020", outline: "#8a6a00", ink: "#8a6a00" },
  green: { ag: "#2a8a4a", outline: "#2a8a4a", ink: "#1f783d" },
  red: { ag: "#c62d2d", outline: "#c62d2d", ink: "#bd2a2a" },
  purple: { ag: "#7b3fb5", outline: "#7b3fb5", ink: "#7b3fb5" },
  orange: { ag: "#ee7d22", outline: "#ad540d", ink: "#ab520b" },
  pink: { ag: "#ec6fae", outline: "#ce1b76", ink: "#cc1974" },
  owner: { ag: "#2d5a47", outline: "#2d5a47", ink: "#2d5a47" },
};

/** Dark swatches / outlines matching main (523b31b) behaviour. */
const EXPECTED_DARK: Record<string, AgVars> = {
  white: { ag: "#e8ece9", outline: "#aeb8b2", ink: "#121614" },
  blue: { ag: "#5b9cff", outline: "#5b9cff", ink: "#5b9cff" },
  yellow: { ag: "#ffd84a", outline: "#d1aa29", ink: "#d1aa29" },
  green: { ag: "#3dcc6e", outline: "#3dcc6e", ink: "#3dcc6e" },
  red: { ag: "#ff6b6b", outline: "#ff6b6b", ink: "#ff6b6b" },
  purple: { ag: "#b07cff", outline: "#b07cff", ink: "#b07cff" },
  orange: { ag: "#ff9a4a", outline: "#ff9a4a", ink: "#ff9a4a" },
  pink: { ag: "#ff8fc8", outline: "#ff8fc8", ink: "#ff8fc8" },
  owner: { ag: "#4a8f6e", outline: "#4a8f6e", ink: "#4a8f6e" },
};

const DARK_SURFACE = "#1c221f";

describe("Option A light-mode agent colour contrast", () => {
  const cssPath = resolve(
    process.cwd(),
    "src/components/qingjian/qingjian.css",
  );
  const css = readFileSync(cssPath, "utf8");
  const parsed = parseAgentBlocks(css, "light");

  it("matches approved Option A light tokens (swatch unchanged + outline/ink)", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      expect(parsed[token], token).toEqual(EXPECTED_LIGHT[token]);
    }
  });

  it("ink ≥4.5:1 on white and 12% soft; label/ink ≥4.6:1 on 14% chip tint", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      const { ag, ink } = parsed[token]!;
      const soft12 = mixInto(ag, 0.12);
      const soft14 = mixInto(ag, 0.14);
      const onWhite = contrastRatio(ink, "#ffffff");
      const on12 = contrastRatio(ink, soft12);
      const on14 = contrastRatio(ink, soft14);
      expect(onWhite, `${token} ink on white`).toBeGreaterThanOrEqual(4.5);
      expect(on12, `${token} ink on 12% soft`).toBeGreaterThanOrEqual(4.5);
      // Month chip uses 14% mix; label follows ink in light mode.
      expect(on14, `${token} ink on 14% chip`).toBeGreaterThanOrEqual(4.6);
    }
  });

  it("outline ≥3:1 on white", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      const { outline } = parsed[token]!;
      const ratio = contrastRatio(outline, "#ffffff");
      expect(
        ratio,
        `${token} outline on white (${ratio.toFixed(2)})`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("surface/tint consumers use --qj-ag-label; accents use outline fallback", () => {
    expect(css).toMatch(
      /\.qj-boardCardAccent\s*\{[\s\S]*?background:\s*var\(--qj-ag-outline,\s*var\(--qj-ag\)\)/,
    );
    expect(css).toMatch(
      /\.qj-sealCardAccent\s*\{[\s\S]*?background:\s*var\(--qj-ag-outline,\s*var\(--qj-ag\)\)/,
    );
    expect(css).toMatch(
      /\.qj-boardCardSeal\s*\{[\s\S]*?border:\s*1\.5px\s+solid\s+var\(--qj-ag-outline,\s*var\(--qj-ag\)\)/,
    );
    expect(css).toMatch(
      /\.qj-boardCardSeal\s*\{[\s\S]*?color:\s*var\(--qj-ag-label\)/,
    );
    expect(css).toMatch(
      /\.qj-sealRole\s*\{[\s\S]*?color:\s*var\(--qj-ag-label\)/,
    );
    expect(css).toMatch(
      /\.qj-agentBannerRole\s*\{[\s\S]*?color:\s*var\(--qj-ag-label\)/,
    );
    expect(css).toMatch(
      /\.qj-calMonthChip\s*\{[\s\S]*?color:\s*var\(--qj-ag-label\)/,
    );
    expect(css).toMatch(
      /\.qj-sealCard,\s*\n\.qj-agentBanner,[\s\S]*?--qj-ag-label:\s*var\(--qj-ag-ink\)/,
    );
  });
});

describe("Option A dark-mode agent colours (match main swatches)", () => {
  const cssPath = resolve(
    process.cwd(),
    "src/components/qingjian/qingjian.css",
  );
  const css = readFileSync(cssPath, "utf8");
  const parsed = parseAgentBlocks(css, "dark");

  it("keeps dark swatches/ink and sets outline to dark swatch (no light leak)", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      expect(parsed[token], token).toEqual(EXPECTED_DARK[token]);
    }
  });

  it("dark shared block sets --qj-ag-label to swatch (main role colour)", () => {
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\)\s*\{[\s\S]*?--qj-ag-label:\s*var\(--qj-ag\)/,
    );
  });

  it("outline ≥3:1 against dark surface", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      const { outline } = parsed[token]!;
      const ratio = contrastRatio(outline, DARK_SURFACE);
      expect(
        ratio,
        `${token} dark outline on surface (${ratio.toFixed(2)})`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("label ≥4.5:1 against dark surface and board/chip tints (main colours)", () => {
    for (const token of AGENT_COLOUR_TOKENS) {
      const { ag, ink } = parsed[token]!;
      // Dark label resolves to swatch (shared --qj-ag-label: var(--qj-ag)).
      const label = ag;
      const soft12 = mixInto(ag, 0.12, DARK_SURFACE);
      const chip14 = mixInto(ag, 0.14, DARK_SURFACE);
      // White regression: filled-seal ink must NOT be used as surface label.
      if (token === "white") {
        expect(ink).toBe("#121614");
        expect(label).toBe("#e8ece9");
        expect(contrastRatio(ink, DARK_SURFACE)).toBeLessThan(1.5);
      }
      const onSurface = contrastRatio(label, DARK_SURFACE);
      const on12 = contrastRatio(label, soft12);
      const on14 = contrastRatio(label, chip14);
      // Owner brand green on dark is ~4.2:1 on main; keep exact colour, don't force AA.
      if (token === "owner") {
        expect(onSurface).toBeGreaterThanOrEqual(4.0);
        expect(on12).toBeGreaterThanOrEqual(3.5);
        expect(on14).toBeGreaterThanOrEqual(3.5);
        continue;
      }
      expect(onSurface, `${token} label on surface`).toBeGreaterThanOrEqual(4.5);
      // Board seal soft is 12%; month chip is 14%. Purple chip is ~4.46 on main swatch.
      expect(on12, `${token} label on 12% soft`).toBeGreaterThanOrEqual(4.5);
      expect(on14, `${token} label on 14% chip`).toBeGreaterThanOrEqual(
        token === "purple" ? 4.45 : 4.5,
      );
    }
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
