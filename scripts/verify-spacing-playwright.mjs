/**
 * Spacing scale visual QA: fake chrome + cards at 390/1280 × light/dark.
 * Also writes before/after pairs when --before-css is given.
 *
 * Usage:
 *   node scripts/verify-spacing-playwright.mjs
 *   node scripts/verify-spacing-playwright.mjs --before-css /tmp/qj-before.css
 */
import { createServer } from "node:http";
import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const artifacts = resolve("/opt/cursor/artifacts");
mkdirSync(artifacts, { recursive: true });

const beforeIdx = process.argv.indexOf("--before-css");
const beforeCssPath =
  beforeIdx >= 0 && process.argv[beforeIdx + 1]
    ? resolve(process.argv[beforeIdx + 1])
    : null;

function extractGlobalsShell(globals) {
  const rootMatch = globals.match(/:root\s*\{[\s\S]*?\n\}/);
  const gutterMq = globals.match(
    /@media \(min-width:\s*640px\)\s*\{\s*:root\s*\{[\s\S]*?\n\s*\}\s*\}/,
  );
  const darkMatch = globals.match(
    /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{[\s\S]*?\n\s*\}\s*\}/,
  );
  return [
    rootMatch?.[0] ?? "",
    gutterMq?.[0] ?? "",
    darkMatch?.[0] ?? "",
  ].join("\n");
}

function buildHtml(qjCss, globalsShell, label) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Spacing QA · ${label}</title>
  <style>
${globalsShell}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100%;
  background: var(--qj-bg);
  color: var(--qj-ink);
  font-family: var(--qj-font-sans);
  line-height: 1.5;
}
${qjCss}
.guide {
  position: fixed; top: 0; bottom: 0; width: 1px; background: #e11;
  z-index: 999; pointer-events: none; opacity: 0.55;
}
  </style>
</head>
<body>
  <div class="qj-app" data-fixture="${label}">
    <header class="qj-top">
      <div class="qj-brandRow">
        <a class="qj-brand" href="#" aria-label="玄机阁">
          <svg class="qj-wordmarkSimple" viewBox="0 0 120 28" aria-hidden="true">
            <text x="0" y="22" font-size="22" font-family="serif" fill="currentColor">玄机阁</text>
          </svg>
        </a>
        <div class="qj-brandTrailing">
          <span class="qj-meta">12月5日<span class="qj-metaRest"> · 周六 · 新加坡</span></span>
          <button type="button" class="qj-accountBtn" aria-label="账户"><span class="qj-accountInitial">阁</span></button>
        </div>
      </div>
      <nav class="qj-tabs" aria-label="主导航">
        <a class="qj-tab qj-tabOn" href="#">主面板</a>
        <a class="qj-tab" href="#">待批<span class="qj-tabN">3</span></a>
        <a class="qj-tab" href="#">待办</a>
        <a class="qj-tab" href="#">月历</a>
        <a class="qj-tab" href="#">专员</a>
        <a class="qj-tab" href="#">看板</a>
      </nav>
    </header>

    <main class="qj-wrap">
      <section class="qj-hero" data-testid="hero">
        <h1>今日摘要</h1>
        <p>假数据：核对 logo、标签、正文与卡片左边线是否对齐。</p>
      </section>

      <div class="qj-counts" data-testid="counts">
        <a class="qj-count qj-countEmphasis" href="#"><b>3</b><span>待批</span></a>
        <a class="qj-count" href="#"><b>5</b><span>待办</span></a>
        <a class="qj-count" href="#"><b>2</b><span>待回音</span></a>
        <a class="qj-count" href="#"><b>1</b><span>搁置</span></a>
      </div>

      <div class="qj-sectionHead">
        <h2>卡片列表</h2>
        <a href="#">全部</a>
      </div>
      <div class="qj-card" data-testid="card">
        <h3>示例事项</h3>
        <p class="qj-role">秘书 · 沈清辞</p>
        <p>正文左边线应与顶栏 logo、标签文字对齐。</p>
      </div>

      <div class="qj-list" data-testid="items" style="margin-top: var(--qj-sp-3)">
        <button type="button" class="qj-item"><div class="qj-itemHead"><strong>事项详情入口</strong></div><p>items 列表行</p></button>
        <button type="button" class="qj-item"><div class="qj-itemHead"><strong>第二行</strong></div><p>假数据</p></button>
      </div>

      <div class="qj-sectionHead"><h2>专员</h2></div>
      <div class="qj-agentsGrid qj-sealGrid" data-testid="agents">
        <a class="qj-sealCard" data-ag="blue" href="#"><span class="qj-sealCardAccent"></span><span class="qj-sealAvatarWrap"><span class="qj-sealAvatar">澜</span></span><h3 class="qj-sealName">纪安澜</h3><p class="qj-sealRole">财务</p></a>
        <a class="qj-sealCard" data-ag="green" href="#"><span class="qj-sealCardAccent"></span><span class="qj-sealAvatarWrap"><span class="qj-sealAvatar">宁</span></span><h3 class="qj-sealName">白芷宁</h3><p class="qj-sealRole">健康</p></a>
        <a class="qj-sealCard" data-ag="owner" href="#"><span class="qj-sealCardAccent"></span><span class="qj-sealAvatarWrap"><span class="qj-sealAvatar">阁</span></span><h3 class="qj-sealName">阁主</h3><p class="qj-sealRole">主人</p></a>
      </div>

      <div class="qj-sectionHead"><h2>看板</h2></div>
      <ul class="qj-boardGrid" data-testid="boards">
        <li class="qj-boardGridItem"><a class="qj-boardCard" data-ag="blue" href="#"><span class="qj-boardCardAccent"></span><div class="qj-boardCardTop"><h2 class="qj-boardCardTitle">公积金</h2></div><p class="qj-boardCardSummary">dashboard 分类页卡片</p></a></li>
        <li class="qj-boardGridItem"><a class="qj-boardCard" data-ag="white" href="#"><span class="qj-boardCardAccent"></span><div class="qj-boardCardTop"><h2 class="qj-boardCardTitle">出行</h2></div><p class="qj-boardCardSummary">假数据</p></a></li>
      </ul>

      <div class="qj-sectionHead"><h2>月历</h2></div>
      <div class="qj-calMonth" data-testid="calendar">
        <div class="qj-calMonthGrid" role="grid">
          <div class="qj-calMonthDow" role="row">
            ${["一","二","三","四","五","六","日"].map((d)=>`<div role="columnheader" class="qj-calMonthDowCell">${d}</div>`).join("")}
          </div>
          <div class="qj-calMonthBody" role="rowgroup">
            <div class="qj-calMonthWeek" role="row">
              ${[1,2,3,4,5,6,7].map((dom)=>`<div role="gridcell" class="qj-calMonthCell${dom===5?" qj-calMonthCellToday":""}"><span class="qj-calMonthDom">${dom}</span></div>`).join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="qj-sectionHead"><h2>登录（结构）</h2></div>
      <div class="qj-card" data-testid="login">
        <h3>玄机阁</h3>
        <p>使用通行密钥登录</p>
        <div class="qj-btnRow" style="margin-top: var(--qj-sp-4)">
          <button type="button" class="qj-btn">通行密钥登录</button>
        </div>
      </div>

      <div class="k-empty" data-testid="empty" style="margin-top: var(--qj-sp-4)">
        <b>空状态</b>
        <p>k-empty 使用 --qj-card-pad</p>
      </div>
    </main>
  </div>
  <div class="guide" id="guide" hidden></div>
</body>
</html>`;
}

async function serveHtml(html) {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return { server, url: `http://127.0.0.1:${port}/` };
}

async function shoot(browser, url, { width, dark, name }) {
  const page = await browser.newPage({
    viewport: { width, height: width <= 400 ? 844 : 900 },
    colorScheme: dark ? "dark" : "light",
  });
  await page.goto(url, { waitUntil: "load" });

  const metrics = await page.evaluate(() => {
    const left = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      return Math.round(el.getBoundingClientRect().left * 100) / 100;
    };
    const tab = document.querySelector(".qj-tab");
    const tabBox = tab?.getBoundingClientRect();
    return {
      brand: left(".qj-brand"),
      tabText: left(".qj-tab"),
      wrap: left(".qj-wrap"),
      hero: left(".qj-hero"),
      card: left("[data-testid=card]"),
      tabHeight: tabBox ? Math.round(tabBox.height * 100) / 100 : null,
      gutter: getComputedStyle(document.documentElement).getPropertyValue("--qj-gutter").trim(),
    };
  });

  // alignment guide at brand (logo) left edge
  const expected = width < 640 ? 16 : 20;
  await page.evaluate(() => {
    const g = document.getElementById("guide");
    const brand = document.querySelector(".qj-brand");
    if (!g || !brand) return;
    g.hidden = false;
    g.style.left = `${brand.getBoundingClientRect().left}px`;
  });

  const path = join(artifacts, name);
  await page.screenshot({ path, fullPage: true });
  await page.close();
  return { path, metrics, expected };
}

const globals = readFileSync(resolve(root, "src/app/globals.css"), "utf8");
const globalsShell = extractGlobalsShell(globals);
const afterCss = readFileSync(
  resolve(root, "src/components/qingjian/qingjian.css"),
  "utf8",
);

const jobs = [{ label: "after", css: afterCss }];
if (beforeCssPath) {
  jobs.unshift({
    label: "before",
    css: readFileSync(beforeCssPath, "utf8"),
  });
}

const browser = await chromium.launch({ headless: true });
const report = [];

for (const job of jobs) {
  // For before screenshots, use OLD globals without spacing vars — inject
  // minimal fallbacks so page still renders if CSS references new vars only in after.
  let shell = globalsShell;
  if (job.label === "before") {
    // before CSS has raw rem; still include new vars so accidental refs don't blank
    shell = globalsShell;
  }
  const html = buildHtml(job.css, shell, job.label);
  const { server, url } = await serveHtml(html);
  try {
    for (const width of [390, 1280]) {
      for (const dark of [false, true]) {
        const theme = dark ? "dark" : "light";
        const name = `spacing_${job.label}_${width}_${theme}.png`;
        const result = await shoot(browser, url, { width, dark, name });
        report.push({
          file: name,
          label: job.label,
          width,
          theme,
          expectedGutter: result.expected,
          ...result.metrics,
        });
        console.log(
          name,
          "brand",
          result.metrics.brand,
          "tab",
          result.metrics.tabText,
          "hero",
          result.metrics.hero,
          "tabH",
          result.metrics.tabHeight,
        );
      }
    }
  } finally {
    server.close();
  }
}

await browser.close();
writeFileSync(
  join(artifacts, "spacing_qa_report.json"),
  JSON.stringify(report, null, 2),
);
console.log("wrote", join(artifacts, "spacing_qa_report.json"));
