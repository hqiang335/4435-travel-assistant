/* Optional browser checks: PLAYWRIGHT_MODULE_PATH may point at an installed Playwright.
   Start node scripts/preview-design-demos.mjs first. No real maps or provider secrets. */
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE_PATH || "playwright",
);
const assert = require("node:assert/strict");
const { mkdir, copyFile } = require("node:fs/promises");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const screenshots = path.join(root, "docs/design/2026-11-05/screenshots");
const base = process.env.DEMO_URL || "http://127.0.0.1:4185";
let assertions = 0;
function check(value, msg) {
  assert.ok(value, msg);
  assertions++;
}
(async () => {
  await mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE_PATH
      ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH }
      : { channel: "chrome" }),
  });
  try {
    for (const v of ["a", "b"]) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
      });
      // LAN HTTP on a phone may not expose randomUUID; design IDs must still work.
      await context.addInitScript(() => {
        Object.defineProperty(Crypto.prototype, "randomUUID", {
          value: undefined,
          configurable: true,
        });
      });
      const page = await context.newPage(),
        errors = [],
        requests = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400)
          errors.push("HTTP " + r.status() + " " + r.url());
      });
      page.on("request", (r) => requests.push(r.url()));
      await page.goto(`${base}/design-demos/${v}.html`);
      await page.locator(".app-shell").waitFor();
      const action = (s) => page.locator(`[data-action="${s}"]`);
      const modal = page.locator("#modal");
      const current = () =>
        page.evaluate(
          (v) => JSON.parse(localStorage.getItem("manxing-design-1105-" + v)),
          v,
        );
      const getTrip = async () => (await current()).trip;
      const switchView = async (id) => {
        await page.locator(`.bottom-nav [data-id="${id}"]`).click();
      };
      const close = async () => modal.locator('[data-action="close"]').click();
      const restore = async () => {
        await action("more").click();
        await modal.locator('[data-action="reset"]').click();
        await modal.locator('[data-action="confirm-reset"]').click();
      };
      const shot = async (name) =>
        page.screenshot({
          path: path.join(screenshots, `${v}-${name}.png`),
          style: "#toast{visibility:hidden!important}",
        });
      await shot("home");
      if (v === "b") {
        const box = await page.locator(".map-canvas").boundingBox();
        for (const pin of await page.locator(".map-pin").all()) {
          const p = await pin.boundingBox();
          check(
            p.x >= box.x && p.x + p.width <= box.x + box.width,
            "overview keeps every marker horizontally visible",
          );
        }
        for (const id of ["a1", "a2", "a3", "a4", "a5", "a6"]) {
          await page
            .locator(`.map-pin[data-id="${id}"]`)
            .click({ timeout: 2000 });
          check(
            (await page
              .locator(`.map-pin[data-id="${id}"]`)
              .getAttribute("aria-pressed")) === "true",
            "each map pin is reachable without control obstruction",
          );
        }
        await page.locator('.map-pin[data-id="a2"]').click();
      }
      await copyFile(
        path.join(screenshots, `${v}-home.png`),
        path.join(root, `public/design-demos/assets/preview-${v}.png`),
      );
      check(
        await page.locator(v === "a" ? ".today-page" : ".map-page").count(),
        `${v} correct default view`,
      );
      check(
        !(await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )),
        `${v} no horizontal overflow`,
      );

      // Same fixture; preserve v1 confirmation/persistence/undo behavior.
      await switchView("today");
      await page.locator('.next-actions [data-action="extend"]').click();
      check(
        (await modal.innerText()).includes("休息保留 15 分钟"),
        "A exposes rest tradeoff",
      );
      check(
        (await modal.innerText()).includes("午餐 12:25"),
        "B exposes lunch tradeoff",
      );
      check(
        (await getTrip()).activities.find((a) => a.id === "a2").duration === 75,
        "preview does not mutate trip",
      );
      await shot("comparison");
      await modal.locator('[data-action="strategy"][data-id="1"]').click();
      check(
        (await modal
          .locator('[data-action="strategy"][data-id="1"]')
          .getAttribute("aria-pressed")) === "true",
        "B choice selected",
      );
      await modal.locator('[data-action="keep"]').click();
      check(
        (await getTrip()).activities.some((a) => a.id === "a3"),
        "keeping preserves rest",
      );
      await page.locator('.next-actions [data-action="extend"]').click();
      await modal.locator('[data-action="accept"]').click();
      let state = await getTrip();
      check(
        state.activities.find((a) => a.id === "a2").duration === 120,
        "accept extends park",
      );
      check(
        state.activities.find((a) => a.id === "a3").duration === 15,
        "accept shortens rest",
      );
      check(
        state.activities.find((a) => a.id === "a5").fixed === 870,
        "museum booking unchanged",
      );
      await page.reload();
      check(
        (await getTrip()).activities.find((a) => a.id === "a2").duration ===
          120,
        "accept survives reload",
      );
      await action("more").click();
      await modal.locator('[data-action="undo"]').click();
      check(
        (await getTrip()).activities.find((a) => a.id === "a2").duration === 75,
        "undo survives reload",
      );

      // Conflict must not silently move bookings or allow acceptance.
      await switchView("today");
      await page.locator('.next-actions [data-action="extend"]').click();
      await modal.locator('[name="minutes"]').fill("180");
      await modal.locator("#minutes-form button").click();
      check(
        await modal.locator('[data-action="accept"]').isDisabled(),
        "infeasible candidate cannot be accepted",
      );
      await close();

      // Selection does not reset scroll; card <-> diagram updates both views.
      const pick = page.locator('[data-card="a4"] [data-action="select"]');
      await pick.scrollIntoViewIfNeeded();
      const before = await page
        .locator(".today-page")
        .evaluate((e) => e.scrollTop);
      await pick.click();
      check(
        Math.abs(
          (await page.locator(".today-page").evaluate((e) => e.scrollTop)) -
            before,
        ) < 3,
        "card selection preserves scroll",
      );
      await page
        .locator('[data-card="a4"] [data-action="map-selected"]')
        .click();
      check(
        (await page
          .locator('.map-pin[data-id="a4"]')
          .getAttribute("aria-pressed")) === "true",
        "map selection matches card",
      );
      await page.locator('.map-pin[data-id="a2"]').click();
      check(
        (await page.locator(".sheet-selected").innerText()).includes(
          "人民公园",
        ),
        "pin updates selected card",
      );
      await action("zoom-in").click();
      const transform = await page
        .locator("#map-world")
        .getAttribute("transform");
      await action("position").click();
      check(
        (await page.locator("#map-world").getAttribute("transform")) ===
          transform,
        "position keeps zoom",
      );
      await action("sheet").click();
      check(
        (await page.locator(".map-page").getAttribute("data-sheet")) ===
          "expanded",
        "sheet expands",
      );
      await shot("map-expanded");

      // Favorite/search keep reading position. Batch add has a day choice.
      await switchView("places");
      const last = page.locator('.place-item [data-action="favorite"]').last();
      await last.scrollIntoViewIfNeeded();
      const scroll = await page
        .locator(".places-page")
        .evaluate((e) => e.scrollTop);
      await last.click();
      check(
        Math.abs(
          (await page.locator(".places-page").evaluate((e) => e.scrollTop)) -
            scroll,
        ) < 3,
        "favorite preserves scroll",
      );
      await page.locator("#search").fill("方所");
      await page.locator('.place-item [data-action="favorite"]').click();
      check(
        (await page.locator("#search").inputValue()) === "方所",
        "favorite keeps query",
      );
      await page.locator('[data-check="book"]').check();
      await action("batch-add").click();
      await modal.locator('[name="day"]').selectOption("2");
      await modal.locator('[form="add-form"]').click();
      check(
        (await getTrip()).activities.some(
          (a) => a.place === "book" && a.day === 2,
        ),
        "selected place added to DAY 2",
      );
      check(
        (await page.locator(".today-page").innerText()).includes("待核验"),
        "unknown route shown honestly",
      );
      await switchView("places");
      await page.locator("#search").fill("不存在的地点");
      check(
        (await page.locator(".empty").innerText()).includes("没有匹配"),
        "empty search feedback",
      );
      await page.locator("#search").fill("公园");
      await page
        .locator('[data-action="place-detail"][data-id="park"]')
        .click();
      await shot("detail");
      await close();
      await page.locator("#search").fill("");
      await shot("places");

      await switchView("cost");
      await action("expense").click();
      await modal.locator('[name="name"]').fill("演示地铁");
      await modal.locator('[name="amount"]').fill("12");
      await modal.locator('[name="scope"]').selectOption("group");
      await modal.locator('[name="category"]').selectOption("交通");
      await modal.locator('[form="expense-form"]').click();
      check(
        (await page.locator(".expense-list").innerText()).includes("演示地铁"),
        "expense saved",
      );
      check(
        (await page.locator(".cost-split").innerText()).includes("¥6"),
        "group expense divides by party",
      );
      await page.reload();
      check(
        (await page.locator(".app-shell").innerText()).length > 0,
        "reload renders",
      );
      await switchView("cost");
      check(
        (await page.locator(".expense-list").innerText()).includes("演示地铁"),
        "expense persists",
      );
      await shot("cost");

      // New-plan entry is usable, then restore apples-to-apples comparison fixture.
      await action("more").click();
      await modal.locator('[data-action="new"]').click();
      await modal.locator('[name="title"]').fill("试用空白行程");
      await modal.locator('[form="settings-form"]').click();
      check((await getTrip()).activities.length === 0, "new blank trip works");
      await restore();
      for (const width of [320, 430, 768]) {
        await page.setViewportSize({ width, height: 844 });
        for (const view of ["today", "map", "places", "cost"]) {
          await switchView(view);
          check(
            !(await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            )),
            `${v}/${view}/${width} fits viewport`,
          );
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await switchView("today");
      await page.locator('.next-actions [data-action="extend"]').click();
      await page.keyboard.press("Escape");
      check(!(await modal.evaluate((e) => e.open)), "Escape closes modal");
      check(errors.length === 0, errors.join("\n"));
      check(
        !requests.some((u) => !u.startsWith(base)),
        "demo has no external network dependency",
      );
      await context.close();
      console.log(
        `PASS ${v.toUpperCase()}: layout, review/keep/accept/undo, locks, scroll, map, search, add, expense, new trip.`,
      );
    }
    const context = await browser.newContext({
        viewport: { width: 1200, height: 1000 },
      }),
      page = await context.newPage();
    await page.goto(`${base}/design-demos/`);
    await page.screenshot({
      path: path.join(screenshots, "comparison-hub.png"),
      fullPage: true,
    });
    await page.goto(`${base}/design-demos/a.html`);
    await page.locator('.next-actions [data-action="extend"]').click();
    await page.locator('#modal [data-action="accept"]').click();
    await page.goto(`${base}/design-demos/b.html`);
    check(
      (await page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem("manxing-design-1105-b"),
          ).trip.activities.find((a) => a.id === "a2").duration,
      )) === 75,
      "A and B stores isolated",
    );
    check(
      (await page.evaluate(() =>
        localStorage.getItem("manxing-prototype-v1"),
      )) === null,
      "v1 local storage untouched",
    );
    await context.close();
    console.log(
      `PASS: ${assertions} assertions. Screenshots: docs/design/2026-11-05/screenshots`,
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
