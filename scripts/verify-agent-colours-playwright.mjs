/**
 * Playwright visual + computed-style checks for Option A + M1.
 * Renders local fixtures with real CSS at 1280/390 × light/dark.
 *
 * Usage: node scripts/verify-agent-colours-playwright.mjs
 */
import { createServer } from "node:http";
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const artifacts = resolve("/opt/cursor/artifacts");
mkdirSync(artifacts, { recursive: true });

const EXPECTED = {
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

const DARK_SWATCH = {
  white: "#e8ece9",
  blue: "#5b9cff",
  yellow: "#ffd84a",
  green: "#3dcc6e",
  red: "#ff6b6b",
  purple: "#b07cff",
  orange: "#ff9a4a",
  pink: "#ff8fc8",
  owner: "#4a8f6e",
};

function rgbToHex(rgb) {
  const m = String(rgb).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return String(rgb).trim().toLowerCase();
  return (
    "#" +
    [m[1], m[2], m[3]]
      .map((n) => Number(n).toString(16).padStart(2, "0"))
      .join("")
  );
}

function renderFixture(outPath, cssPath) {
  const r = spawnSync(
    process.execPath,
    [join(root, "scripts/render-agent-colour-fixture.mjs"), outPath, "--css", cssPath],
    { encoding: "utf8" },
  );
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || "fixture render failed");
  }
}

async function serveFile(filePath) {
  const html = readFileSync(filePath);
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

async function checkPage(page, { width, colorScheme, label }) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.emulateMedia({ colorScheme });
  await page.goto(page._fixtureUrl, { waitUntil: "load" });

  const failures = [];

  if (colorScheme === "light") {
    for (const [ag, expected] of Object.entries(EXPECTED)) {
      const got = await page.locator(`.qj-sealCard[data-ag="${ag}"]`).evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          ag: cs.getPropertyValue("--qj-ag").trim(),
          outline: cs.getPropertyValue("--qj-ag-outline").trim(),
          ink: cs.getPropertyValue("--qj-ag-ink").trim(),
          roleColor: getComputedStyle(el.querySelector(".qj-sealRole")).color,
          accentBg: getComputedStyle(el.querySelector(".qj-sealCardAccent")).backgroundColor,
          avatarBorder: getComputedStyle(el.querySelector(".qj-sealAvatar")).borderColor,
        };
      });
      if (got.ag.toLowerCase() !== expected.ag) {
        failures.push(`${label} ${ag} --qj-ag ${got.ag} != ${expected.ag}`);
      }
      if (got.outline.toLowerCase() !== expected.outline) {
        failures.push(`${label} ${ag} --qj-ag-outline ${got.outline} != ${expected.outline}`);
      }
      if (got.ink.toLowerCase() !== expected.ink) {
        failures.push(`${label} ${ag} --qj-ag-ink ${got.ink} != ${expected.ink}`);
      }
      if (rgbToHex(got.roleColor) !== expected.ink) {
        failures.push(`${label} ${ag} role color ${rgbToHex(got.roleColor)} != ${expected.ink}`);
      }
      if (rgbToHex(got.accentBg) !== expected.outline) {
        failures.push(`${label} ${ag} accent ${rgbToHex(got.accentBg)} != ${expected.outline}`);
      }
      if (rgbToHex(got.avatarBorder) !== expected.outline) {
        failures.push(
          `${label} ${ag} avatar border ${rgbToHex(got.avatarBorder)} != ${expected.outline}`,
        );
      }
    }
  } else {
    for (const [ag, swatch] of Object.entries(DARK_SWATCH)) {
      const got = await page
        .locator(`.qj-sealCard[data-ag="${ag}"]`)
        .evaluate((el) => getComputedStyle(el).getPropertyValue("--qj-ag").trim());
      if (got.toLowerCase() !== swatch) {
        failures.push(`${label} dark ${ag} --qj-ag ${got} != ${swatch}`);
      }
    }
  }

  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
    };
  });
  if (overflow.scrollWidth > overflow.clientWidth + 1) {
    failures.push(
      `${label} horizontal overflow ${overflow.scrollWidth} > ${overflow.clientWidth}`,
    );
  }

  if (width === 390) {
    const chip = page.locator(".qj-calMonthChip").first();
    const chipInfo = await chip.evaluate((el) => {
      const cs = getComputedStyle(el);
      const seal = el.querySelector("span[aria-hidden]");
      const sealCs = seal ? getComputedStyle(seal) : null;
      const cell = el.closest(".qj-calMonthCell");
      // Clone without aria-hidden seal so we inspect the visible title string.
      const clone = el.cloneNode(true);
      clone.querySelectorAll("[aria-hidden]").forEach((n) => n.remove());
      return {
        fontSize: cs.fontSize,
        borderLeftColor: cs.borderLeftColor,
        sealDisplay: sealCs?.display ?? null,
        cellMinHeight: cell ? getComputedStyle(cell).minHeight : null,
        titleText: clone.textContent?.replace(/\s+/g, " ").trim() ?? "",
        titleAttr: el.getAttribute("title") ?? "",
      };
    });
    if (chipInfo.fontSize !== "9.6px") {
      // 0.6rem at default 16px
      failures.push(`${label} month chip font-size ${chipInfo.fontSize} != 9.6px`);
    }
    if (chipInfo.sealDisplay !== "none") {
      failures.push(`${label} month chip seal display ${chipInfo.sealDisplay}`);
    }
    if (chipInfo.cellMinHeight !== "56px") {
      // 3.5rem
      failures.push(`${label} month cell min-height ${chipInfo.cellMinHeight}`);
    }
    if (!chipInfo.titleText || chipInfo.titleText.length < 2) {
      failures.push(`${label} month chip missing title text: ${chipInfo.titleText}`);
    }
    if (!chipInfo.titleAttr.includes("：")) {
      failures.push(`${label} month chip missing accessible title attr`);
    }

    const dow = await page.locator(".qj-homeCalDow").first().evaluate((el) =>
      getComputedStyle(el).fontSize,
    );
    if (dow !== "13px") {
      // 0.8125rem
      failures.push(`${label} homeCalDow font-size ${dow} != 13px`);
    }
  }

  const shotPath = join(
    artifacts,
    `agent-colours-${label.replace(/\s+/g, "-")}.png`,
  );
  await page.screenshot({ path: shotPath, fullPage: true });
  return { failures, shotPath };
}

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), "qj-ag-"));
  const afterHtml = join(tmp, "after.html");
  const beforeCss = join(tmp, "before.css");
  const beforeHtml = join(tmp, "before.html");

  // After = current tree CSS
  renderFixture(afterHtml, resolve(root, "src/components/qingjian/qingjian.css"));

  // Before = main CSS at 523b31b (for PR screenshots)
  const show = spawnSync("git", ["show", "main:src/components/qingjian/qingjian.css"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 5_000_000,
  });
  if (show.status !== 0) throw new Error(show.stderr || "git show main css failed");
  writeFileSync(beforeCss, show.stdout);
  renderFixture(beforeHtml, beforeCss);

  const browser = await chromium.launch({ headless: true });
  const allFailures = [];
  const shots = [];

  for (const [name, file] of [
    ["after", afterHtml],
    ["before", beforeHtml],
  ]) {
    const { url, close } = await serveFile(file);
    try {
      for (const width of [1280, 390]) {
        for (const colorScheme of ["light", "dark"]) {
          // Only need before shots for light desktop + mobile light (comparison)
          if (name === "before" && !(colorScheme === "light")) continue;
          const context = await browser.newContext({
            colorScheme,
            viewport: { width, height: width === 390 ? 844 : 900 },
          });
          const page = await context.newPage();
          page._fixtureUrl = url;
          const label = `${name}-${colorScheme}-${width}`;
          const result = await checkPage(page, { width, colorScheme, label });
          shots.push(result.shotPath);
          // Style assertions only for after fixtures
          if (name === "after") allFailures.push(...result.failures);
          await context.close();
        }
      }
    } finally {
      await close();
    }
  }

  await browser.close();

  const report = {
    ok: allFailures.length === 0,
    failures: allFailures,
    shots,
  };
  writeFileSync(join(artifacts, "agent-colours-playwright-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (allFailures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
