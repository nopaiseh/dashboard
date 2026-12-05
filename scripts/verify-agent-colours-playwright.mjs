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

const EXPECTED_LIGHT = {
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

const EXPECTED_DARK = {
  white: { ag: "#e8ece9", outline: "#aeb8b2", ink: "#121614", label: "#e8ece9" },
  blue: { ag: "#5b9cff", outline: "#5b9cff", ink: "#5b9cff", label: "#5b9cff" },
  yellow: { ag: "#ffd84a", outline: "#d1aa29", ink: "#d1aa29", label: "#ffd84a" },
  green: { ag: "#3dcc6e", outline: "#3dcc6e", ink: "#3dcc6e", label: "#3dcc6e" },
  red: { ag: "#ff6b6b", outline: "#ff6b6b", ink: "#ff6b6b", label: "#ff6b6b" },
  purple: { ag: "#b07cff", outline: "#b07cff", ink: "#b07cff", label: "#b07cff" },
  orange: { ag: "#ff9a4a", outline: "#ff9a4a", ink: "#ff9a4a", label: "#ff9a4a" },
  pink: { ag: "#ff8fc8", outline: "#ff8fc8", ink: "#ff8fc8", label: "#ff8fc8" },
  owner: { ag: "#4a8f6e", outline: "#4a8f6e", ink: "#4a8f6e", label: "#4a8f6e" },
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
    [
      join(root, "scripts/render-agent-colour-fixture.mjs"),
      outPath,
      "--css",
      cssPath,
    ],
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
  await new Promise((resolvePromise) =>
    server.listen(0, "127.0.0.1", resolvePromise),
  );
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

async function readAgentVars(page, ag) {
  return page.locator(`.qj-sealCard[data-ag="${ag}"]`).evaluate((el) => {
    const cs = getComputedStyle(el);
    const role = el.querySelector(".qj-sealRole");
    const accent = el.querySelector(".qj-sealCardAccent");
    const avatar = el.querySelector(".qj-sealAvatar");
    return {
      ag: cs.getPropertyValue("--qj-ag").trim(),
      outline: cs.getPropertyValue("--qj-ag-outline").trim(),
      ink: cs.getPropertyValue("--qj-ag-ink").trim(),
      label: cs.getPropertyValue("--qj-ag-label").trim(),
      roleColor: role ? getComputedStyle(role).color : "",
      accentBg: accent ? getComputedStyle(accent).backgroundColor : "",
      avatarBorder: avatar ? getComputedStyle(avatar).borderColor : "",
    };
  });
}

async function checkPage(page, { width, colorScheme, label, compareMain }) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.emulateMedia({ colorScheme });
  await page.goto(page._fixtureUrl, { waitUntil: "load" });

  const failures = [];

  if (colorScheme === "light") {
    for (const [ag, expected] of Object.entries(EXPECTED_LIGHT)) {
      const got = await readAgentVars(page, ag);
      if (got.ag.toLowerCase() !== expected.ag) {
        failures.push(`${label} ${ag} --qj-ag ${got.ag} != ${expected.ag}`);
      }
      if (got.outline.toLowerCase() !== expected.outline) {
        failures.push(
          `${label} ${ag} --qj-ag-outline ${got.outline} != ${expected.outline}`,
        );
      }
      if (got.ink.toLowerCase() !== expected.ink) {
        failures.push(`${label} ${ag} --qj-ag-ink ${got.ink} != ${expected.ink}`);
      }
      // Light label follows ink.
      const labelHex = (got.label || got.ink).toLowerCase();
      if (labelHex && labelHex !== expected.ink && labelHex !== "") {
        // computed --qj-ag-label may be empty if unresolved; role colour is source of truth
      }
      if (rgbToHex(got.roleColor) !== expected.ink) {
        failures.push(
          `${label} ${ag} role/label ${rgbToHex(got.roleColor)} != ${expected.ink}`,
        );
      }
      if (rgbToHex(got.accentBg) !== expected.outline) {
        failures.push(
          `${label} ${ag} accent ${rgbToHex(got.accentBg)} != ${expected.outline}`,
        );
      }
      if (rgbToHex(got.avatarBorder) !== expected.outline) {
        failures.push(
          `${label} ${ag} avatar border ${rgbToHex(got.avatarBorder)} != ${expected.outline}`,
        );
      }
    }
  } else {
    for (const [ag, expected] of Object.entries(EXPECTED_DARK)) {
      const got = await readAgentVars(page, ag);
      if (got.ag.toLowerCase() !== expected.ag) {
        failures.push(`${label} ${ag} --qj-ag ${got.ag} != ${expected.ag}`);
      }
      if (got.outline.toLowerCase() !== expected.outline) {
        failures.push(
          `${label} ${ag} --qj-ag-outline ${got.outline} != ${expected.outline}`,
        );
      }
      if (got.ink.toLowerCase() !== expected.ink) {
        failures.push(`${label} ${ag} --qj-ag-ink ${got.ink} != ${expected.ink}`);
      }
      if (rgbToHex(got.roleColor) !== expected.label) {
        failures.push(
          `${label} ${ag} role/label ${rgbToHex(got.roleColor)} != ${expected.label}`,
        );
      }
      if (rgbToHex(got.accentBg) !== expected.outline) {
        failures.push(
          `${label} ${ag} accent ${rgbToHex(got.accentBg)} != ${expected.outline}`,
        );
      }
      // Compare dark outline + label against main (main outline falls back to swatch).
      if (compareMain) {
        const mainGot = await compareMain(ag);
        const mainOutline = (
          mainGot.outline || mainGot.ag
        ).toLowerCase();
        const mainRole = rgbToHex(mainGot.roleColor);
        const afterOutline = (got.outline || got.ag).toLowerCase();
        if (afterOutline !== mainOutline) {
          failures.push(
            `${label} ${ag} dark outline vs main ${afterOutline} != ${mainOutline}`,
          );
        }
        if (rgbToHex(got.roleColor) !== mainRole) {
          failures.push(
            `${label} ${ag} dark label vs main ${rgbToHex(got.roleColor)} != ${mainRole}`,
          );
        }
        if (got.ag.toLowerCase() !== mainGot.ag.toLowerCase()) {
          failures.push(
            `${label} ${ag} dark swatch vs main ${got.ag} != ${mainGot.ag}`,
          );
        }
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
      const clone = el.cloneNode(true);
      clone.querySelectorAll("[aria-hidden]").forEach((n) => n.remove());
      return {
        fontSize: cs.fontSize,
        sealDisplay: sealCs?.display ?? null,
        cellMinHeight: cell ? getComputedStyle(cell).minHeight : null,
        titleText: clone.textContent?.replace(/\s+/g, " ").trim() ?? "",
        titleAttr: el.getAttribute("title") ?? "",
      };
    });
    if (chipInfo.fontSize !== "9.6px") {
      failures.push(`${label} month chip font-size ${chipInfo.fontSize} != 9.6px`);
    }
    if (chipInfo.sealDisplay !== "none") {
      failures.push(`${label} month chip seal display ${chipInfo.sealDisplay}`);
    }
    if (chipInfo.cellMinHeight !== "56px") {
      failures.push(`${label} month cell min-height ${chipInfo.cellMinHeight}`);
    }
    if (!chipInfo.titleText || chipInfo.titleText.length < 2) {
      failures.push(`${label} month chip missing title text: ${chipInfo.titleText}`);
    }
    if (!chipInfo.titleAttr.includes("：")) {
      failures.push(`${label} month chip missing accessible title attr`);
    }

    const dow = await page
      .locator(".qj-homeCalDow")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize);
    if (dow !== "13px") {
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

  renderFixture(afterHtml, resolve(root, "src/components/qingjian/qingjian.css"));

  const show = spawnSync(
    "git",
    ["show", "main:src/components/qingjian/qingjian.css"],
    { cwd: root, encoding: "utf8", maxBuffer: 5_000_000 },
  );
  if (show.status !== 0) throw new Error(show.stderr || "git show main css failed");
  writeFileSync(beforeCss, show.stdout);
  renderFixture(beforeHtml, beforeCss);

  const browser = await chromium.launch({ headless: true });
  const allFailures = [];
  const shots = [];

  const beforeServer = await serveFile(beforeHtml);
  const afterServer = await serveFile(afterHtml);

  try {
    // Cache main dark computed vars for comparison.
    const mainDarkCtx = await browser.newContext({
      colorScheme: "dark",
      viewport: { width: 1280, height: 900 },
    });
    const mainDarkPage = await mainDarkCtx.newPage();
    await mainDarkPage.goto(beforeServer.url, { waitUntil: "load" });
    const mainDarkByAg = {};
    for (const ag of Object.keys(EXPECTED_DARK)) {
      mainDarkByAg[ag] = await readAgentVars(mainDarkPage, ag);
    }
    await mainDarkCtx.close();

    for (const [name, url] of [
      ["after", afterServer.url],
      ["before", beforeServer.url],
    ]) {
      for (const width of [1280, 390]) {
        for (const colorScheme of ["light", "dark"]) {
          if (name === "before" && colorScheme === "dark" && width === 390) continue;
          const context = await browser.newContext({
            colorScheme,
            viewport: { width, height: width === 390 ? 844 : 900 },
          });
          const page = await context.newPage();
          page._fixtureUrl = url;
          const label = `${name}-${colorScheme}-${width}`;
          const compareMain =
            name === "after" && colorScheme === "dark"
              ? async (ag) => mainDarkByAg[ag]
              : null;
          const result = await checkPage(page, {
            width,
            colorScheme,
            label,
            compareMain,
          });
          shots.push(result.shotPath);
          if (name === "after") allFailures.push(...result.failures);
          await context.close();
        }
      }
    }
  } finally {
    await beforeServer.close();
    await afterServer.close();
  }

  await browser.close();

  const report = {
    ok: allFailures.length === 0,
    failures: allFailures,
    shots,
  };
  writeFileSync(
    join(artifacts, "agent-colours-playwright-report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  if (allFailures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
