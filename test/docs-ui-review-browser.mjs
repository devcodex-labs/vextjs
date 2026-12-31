import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { normalizeDocsConfig } from "../dist/lib/docs/normalize-config.js";
import {
  VEXT_DOCS_APP_JS,
  VEXT_DOCS_STYLE_CSS,
} from "../dist/lib/docs/renderers/vext-assets.js";
import { renderVextDocsHTML } from "../dist/lib/docs/renderers/vext-html.js";

const string = { type: "string" };
const category = { in: "query", name: "category", schema: string };
const term = { in: "query", name: "term", schema: string };
const locale = { in: "header", name: "Accept-Language", schema: string };
const scenarios = [
  "alpha",
  "beta",
  "gamma",
  "short",
  "empty",
  "binary",
  "failure",
];
const requestGroups = {
  alpha: { query: ["category", "term"], header: ["Accept-Language"] },
};
const longResponse =
  '{"wide":9007199254740993,"items":[' +
  Array.from({ length: 200 }, (_, index) =>
    JSON.stringify({ index, value: "x".repeat(80) }),
  ).join(",") +
  "]}";
const properties = {
  level: {
    type: "object",
    properties: { leaf: { ...string, description: "Project description" } },
  },
  plain: string,
};
const schema = { type: "object", properties, required: ["plain"] };
const emptySchema = {
  type: "object",
  properties: { outer: { properties: { inner: string } } },
};
const responses = {
  200: {
    description: "Explicit project response",
    content: {
      "application/json": {
        schema,
        examples: {
          first: { value: { plain: "first" } },
          second: {
            value: {
              plain: "second",
              items: Array.from({ length: 32 }, (_, index) => ({
                index,
                value: "fixture",
              })),
            },
          },
        },
      },
      "text/plain": { example: "text example" },
    },
  },
  ...Object.fromEntries(
    [201, 202, 204, 400, 401, 403, 404, 422, 500].map((status) => [
      status,
      {
        description: "Project status " + status,
        content: { "application/json": { schema: emptySchema } },
      },
    ]),
  ),
};
const spec = {
  openapi: "3.0.3",
  info: { title: "Docs UI fixture", version: "1" },
  components: { schemas: { ErrorResponse: emptySchema } },
  paths: {
    "/review": {
      get: {
        summary: "Local response fixture",
        description:
          "Requests run against an isolated HTTP fixture. " +
          "Fixture text. ".repeat(32) +
          "End of project description.",
        parameters: [category, term, locale].map((parameter) => ({
          ...parameter,
          examples: Object.fromEntries(
            scenarios
              .filter((key) => parameter === category || key === "alpha")
              .map((key) => [
                key,
                {
                  summary: key === "gamma" ? "长中文示例名称".repeat(18) : key,
                  value: key,
                },
              ]),
          ),
        })),
        "x-vext-docs-request-groups": requestGroups,
        responses,
      },
    },
    "/structure": {
      get: {
        responses: {
          200: {
            description: "Only structure",
            content: { "application/json": { schema: emptySchema } },
          },
          500: {
            description: "Internal server error",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/json": {
      post: {
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { plain: string },
                required: ["plain"],
              },
              example: { plain: "fixture" },
            },
          },
        },
        responses: { 200: responses[200] },
      },
    },
  },
};
const items = [
  ...["first", "second", "authored"].map((member) => ({
    id: "service:review#" + member,
    kind: "service",
    title: "services.review." + member,
    sourceFile: "services/review.ts",
    exportName: member,
    params:
      member === "first" ? [{ name: "input", type: "string" }] : undefined,
    examples:
      member === "authored"
        ? ['await app.services.review.authored("fixture");']
        : undefined,
  })),
  {
    id: "model:prisma#FixtureModel",
    kind: "model",
    title: "FixtureModel",
    sourceFile: "prisma/schema.prisma",
    model: {
      sourceId: "prisma",
      parserId: "prisma",
      name: "FixtureModel",
      parseStatus: "complete",
      primaryKey: ["fixtureId"],
      fields: [
        {
          name: "fixtureId",
          type: "Int",
          nullable: false,
          isList: false,
          hasDefault: true,
          mappedName: "fixture_id",
        },
      ],
    },
  },
];
const config = normalizeDocsConfig();
const shell = renderVextDocsHTML(config);
const endpoints = config.publicEndpoints;
const documentAssets = new Map([
  [endpoints.page, ["text/html", shell]],
  [endpoints.appJs, ["text/javascript", VEXT_DOCS_APP_JS]],
  [endpoints.styleCss, ["text/css", VEXT_DOCS_STYLE_CSS]],
  [
    endpoints.config,
    [
      "application/json",
      JSON.stringify({
        ui: config.ui,
        endpoints,
        tryItOut: config.tryItOut,
        sources: [],
      }),
    ],
  ],
  [endpoints.openapi, ["application/json", JSON.stringify(spec)]],
  [endpoints.code, ["application/json", JSON.stringify({ items })]],
]);
const received = [];
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const asset = documentAssets.get(url.pathname);
  if (asset) {
    res.setHeader("Content-Type", asset[0]);
    res.end(asset[1]);
    return;
  }
  if (url.pathname !== "/review") {
    res.writeHead(404).end();
    return;
  }
  const category = url.searchParams.get("category");
  received.push({
    category,
    search: url.search,
    locale: req.headers["accept-language"],
  });
  if (category === "failure") {
    req.socket.destroy();
    return;
  }
  if (category === "empty") {
    res.writeHead(204).end();
    return;
  }
  if (category === "binary") {
    res
      .writeHead(200, { "Content-Type": "application/octet-stream" })
      .end(Buffer.from([0, 255, 1]));
    return;
  }
  res
    .writeHead(200, { "Content-Type": "application/json" })
    .end(category === "short" ? '{"ok":false}' : longResponse);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  const context = await browser.newContext({
    viewport: { width: 1680, height: 893 },
    permissions: ["clipboard-read", "clipboard-write"],
    colorScheme: "dark",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const nav = page.locator("#vext-docs-nav");
  const dock = page.locator("#vext-docs-console-dock");
  const outline = page.locator(".vext-docs-outline");
  const article = page.locator(".vext-docs-operation");
  const tab = (host, name) => host.getByRole("tab", { name, exact: true });
  const button = (host, name) =>
    host.getByRole("button", { name, exact: true });
  const evidence = { sizes: [] };

  await page.addInitScript(() => {
    Object.defineProperty(performance, "now", { value: () => 100 });
    window.VextDocsHooks = {
      beforeRequest({ request }) {
        const url = new URL(request.target, location.href);
        if (url.searchParams.get("category") !== "beta") return;
        url.searchParams.set("hook", "fixture");
        return { target: url.href };
      },
    };
  });
  await page.goto(base + "/docs#vext-docs-operation-get-review");
  await tab(article, "Parameters").click();
  const picker = article.getByRole("combobox", { name: "Choose example" });
  await picker.waitFor();
  assert.equal(
    await picker.evaluate((node) => getComputedStyle(node).colorScheme),
    "dark",
  );
  await picker.focus();
  for (const index of ["1", "2"]) {
    await picker.press("ArrowDown");
    assert.equal(await picker.inputValue(), index);
    assert.equal(
      await picker.evaluate((node) => node === document.activeElement),
      true,
    );
  }
  assert.match(await picker.getAttribute("title"), /^长中文/u);
  await picker.press("Tab");
  assert.equal(
    await button(article, "Copy example").evaluate(
      (node) => node === document.activeElement,
    ),
    true,
  );
  await picker.selectOption({ label: "alpha" });
  await button(article, "Use in console").click();
  assert.match(
    await dock.getByRole("tab", { selected: true }).innerText(),
    /^Params \(2\)$/u,
  );
  assert.match(
    await dock.locator(".vext-docs-console-route").innerText(),
    /Request draft.*term=alpha/su,
  );
  assert.equal(received.length, 0);
  await tab(dock, "Headers (1)").click();
  assert.equal(
    await dock
      .getByRole("textbox", { name: "Accept-Language", exact: true })
      .inputValue(),
    "alpha",
  );
  await tab(dock, "Response").click();
  assert.equal(await button(dock, "Copy URL").isDisabled(), true);
  assert.equal(
    await dock.locator(".vext-docs-tryout-result").innerText(),
    "No request sent.",
  );
  await dock.getByRole("tab", { name: /^Params/ }).click();

  await tab(article, "Request examples").click();
  const examples = article.locator(".vext-docs-example-nav");
  await button(examples, "beta").click();
  await button(article, "Send example request").click();
  await button(article, "Cancel").click();
  assert.equal(received.length, 0);
  await button(article, "Send example request").click();
  await button(article, "Confirm send GET").click();
  const inline = article.locator("[data-example-result]:visible");
  await button(inline, "Response preview").click();
  await inline.getByText("Partial preview", { exact: true }).waitFor();
  await button(inline, "Open result in console").click();
  assert.equal(received.length, 1);
  assert.equal(received[0].search, "?category=beta&hook=fixture");
  const route = dock.locator(".vext-docs-console-route");
  assert.match(
    await route.innerText(),
    /Last request.*category=beta&hook=fixture/su,
  );
  await button(dock, "Copy URL").click();
  assert.equal(await clipboard(), base + "/review?category=beta&hook=fixture");
  assert.match(
    await dock.locator(".vext-docs-response-summary").innerText(),
    /0ms/u,
  );
  const toolbar = dock.locator(".vext-docs-response-toolbar");
  const result = dock.locator(".vext-docs-tryout-result");
  assert.equal(
    await button(toolbar, "Pretty body").getAttribute("aria-pressed"),
    "true",
  );
  assert.match(await result.innerText(), /9007199254740993/u);
  for (const [width, height] of [
    [1680, 893],
    [1680, 949],
    [1280, 720],
    [1280, 470],
  ]) {
    await page.setViewportSize({ width, height });
    const measurement = await result.evaluate((node) => {
      const body = node.closest(".vext-docs-console-body");
      const style = getComputedStyle(body);
      return {
        result: Math.round(node.getBoundingClientRect().height),
        body: body.clientHeight,
        available: Math.round(
          body.clientHeight -
            parseFloat(style.paddingBlockStart) -
            parseFloat(style.paddingBlockEnd),
        ),
        panel: Math.round(node.parentElement.getBoundingClientRect().height),
        toolbar: Math.round(
          node.previousElementSibling.getBoundingClientRect().height,
        ),
        scrollHeight: node.scrollHeight,
      };
    });
    assert.ok(
      measurement.scrollHeight > measurement.result,
      JSON.stringify(measurement),
    );
    assert.ok(measurement.result > 90);
    assert.ok(
      Math.abs(measurement.panel - Math.max(230, measurement.available)) <= 2,
    );
    assert.ok(
      Math.abs(
        measurement.result + measurement.toolbar + 8 - measurement.panel,
      ) <= 2,
    );
    evidence.sizes.push({ width, height, ...measurement });
  }
  await page.setViewportSize({ width: 1680, height: 893 });
  evidence.scrollbars = [];
  const stablePaint = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
  const captureScrollbar = async (clip, points, name) => {
    await stablePaint();
    const directory = process.env.VEXT_DOCS_SCROLLBAR_EVIDENCE;
    const image = await page.screenshot({
      clip,
      ...(directory && name ? { path: join(directory, name + ".png") } : {}),
    });
    return page.evaluate(
      async ({ encoded, points }) => {
        const bitmap = await createImageBitmap(
          new Blob(
            [
              Uint8Array.from(atob(encoded), (character) =>
                character.charCodeAt(0),
              ),
            ],
            { type: "image/png" },
          ),
        );
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d");
        context.drawImage(bitmap, 0, 0);
        return points.map(([x, y]) =>
          [...context.getImageData(x, y, 1, 1).data].slice(0, 3),
        );
      },
      { encoded: image.toString("base64"), points },
    );
  };
  const luminance = (rgb) =>
    rgb.reduce((total, channel, index) => {
      const value = channel / 255;
      return (
        total +
        [0.2126, 0.7152, 0.0722][index] *
          (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(0, 0);
    const handle = await result.elementHandle();
    const { x, y, width, height } = await result.boundingBox();
    const clip = {
      x: Math.floor(x),
      y: Math.floor(y),
      width: Math.floor(width),
      height: Math.floor(height),
    };
    const xWithin = clip.width - 7;
    const points = [
      [xWithin, 10],
      [xWithin, 70],
      [xWithin - 18, 70],
    ];
    const [thumb, track, code] = await captureScrollbar(
      clip,
      points,
      "response-" + colorScheme,
    );
    const [bright, dim] = [luminance(thumb), luminance(track)].sort(
      (a, b) => b - a,
    );
    const contrast = (bright + 0.05) / (dim + 0.05);
    assert.ok(
      contrast >= 3,
      JSON.stringify({ colorScheme, thumb, track, contrast }),
    );
    assert.notDeepEqual(track, code);
    const start = await result.evaluate((node) => node.scrollTop);
    assert.equal(start, 0);
    const toolbarBefore = await toolbar.boundingBox();
    await page.mouse.move(clip.x + xWithin, clip.y + 10);
    const [hover] = await captureScrollbar(clip, [points[0]]);
    assert.notDeepEqual(hover, thumb);
    await page.mouse.down();
    await page.mouse.move(clip.x + xWithin, clip.y + 95, { steps: 10 });
    await page.mouse.up();
    const draggedTo = await result.evaluate((node) => node.scrollTop);
    assert.ok(draggedTo > 0);
    await result.press("End");
    await page.waitForFunction(
      (node) =>
        Math.abs(node.scrollHeight - node.clientHeight - node.scrollTop) <= 1,
      handle,
    );
    const bottom = await result.evaluate((node) => node.scrollTop);
    await result.press("Home");
    await page.waitForFunction((node) => node.scrollTop === 0, handle);
    assert.deepEqual(await toolbar.boundingBox(), toolbarBefore);
    evidence.scrollbars.push({
      colorScheme,
      thumb,
      track,
      hover,
      contrast,
      start,
      draggedTo,
      bottom,
      returnedTo: 0,
    });
    await handle.dispose();
  }
  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(
    await result.evaluate((node) => getComputedStyle(node).scrollbarColor),
    "auto",
  );
  await page.emulateMedia({ forcedColors: "none", colorScheme: "dark" });
  await button(toolbar, "Raw body").click();
  assert.equal(
    await button(toolbar, "Raw body").getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(
    await button(toolbar, "Pretty body").getAttribute("aria-pressed"),
    "false",
  );
  assert.equal(await result.locator("pre").textContent(), longResponse);
  assert.ok(
    await result.evaluate((node) => node.scrollWidth > node.clientWidth),
  );
  const rawBounds = await result.boundingBox();
  const horizontalX = Math.floor(rawBounds.x) + 10;
  const horizontalY = Math.floor(rawBounds.y + rawBounds.height) - 7;
  await page.mouse.move(horizontalX, horizontalY);
  await page.mouse.down();
  await page.mouse.move(horizontalX + 85, horizontalY, { steps: 10 });
  await page.mouse.up();
  evidence.rawScrollLeft = await result.evaluate((node) => node.scrollLeft);
  assert.ok(evidence.rawScrollLeft > 0);
  await button(toolbar, "Copy body").click();
  assert.equal(await clipboard(), longResponse);
  await toolbar.getByText("Response details", { exact: true }).click();
  await toolbar.getByText("Request headers", { exact: false }).waitFor();
  await tab(dock, "History").click();
  const latest = dock.locator(".vext-docs-history-list li").first();
  assert.match(await latest.innerText(), /200.*beta.*GET \/review/su);
  await latest.getByText("Full request URL").click();
  assert.match(await latest.innerText(), /category=beta&hook=fixture/u);
  await dock.getByRole("tab", { name: /^Params/ }).click();
  assert.match(await route.innerText(), /Request draft.*term=alpha/su);

  for (const [scenario, expected] of [
    ["short", /"ok":false/u],
    ["empty", /No response body/u],
    ["binary", /application\/octet-stream · 3 bytes/u],
    ["failure", /The browser did not receive a response/u],
  ]) {
    await button(examples, scenario).click();
    await button(article, "Send example request").click();
    await article
      .locator("[data-example-result]:visible")
      .filter({ hasText: scenario })
      .waitFor();
    await button(article, "Open result in console").click();
    assert.match(await result.innerText(), expected);
    if (scenario === "short") {
      const boxes = await result.evaluate((node) => ({
        width: node.offsetWidth - node.clientWidth,
        height: node.offsetHeight - node.clientHeight,
        overflow: node.scrollHeight - node.clientHeight,
        outerOverflow:
          node.closest(".vext-docs-console-body").scrollHeight -
          node.closest(".vext-docs-console-body").clientHeight,
      }));
      assert.deepEqual(boxes, {
        width: 0,
        height: 0,
        overflow: 0,
        outerOverflow: 0,
      });
    }
    if (scenario === "failure") {
      assert.match(await route.innerText(), /Attempted request/u);
      assert.doesNotMatch(await dock.innerText(), /Not sent\./u);
    }
  }
  assert.deepEqual(
    [...new Set(received.map(({ category }) => category))],
    ["beta", "short", "empty", "binary", "failure"],
  );

  await tab(dock, "Samples").click();
  for (const language of ["cURL", "Browser fetch", "Node fetch", "Axios"]) {
    await tab(dock, language).click();
    const visible = dock.locator(".vext-docs-code-sample:visible");
    const code = await visible.locator("pre").textContent();
    await button(visible, "Wrap lines").click();
    assert.equal(await visible.locator("pre").textContent(), code);
    await button(visible, "Copy " + language).click();
    assert.equal(await clipboard(), code);
  }
  await dock.locator("summary").first().click();
  await tab(article, "Responses").click();
  assert.equal(
    await article
      .locator(".vext-docs-field-table.is-two-column:visible")
      .count(),
    0,
  );
  const responsePicker = article.getByRole("combobox", {
    name: "Choose example",
  });
  await responsePicker.selectOption({ label: "second" });
  const media = article.getByRole("combobox", { name: "Response media type" });
  await media.focus();
  await media.press("ArrowDown");
  assert.equal(await media.inputValue(), "text/plain");
  assert.equal(
    await media.evaluate((node) => node === document.activeElement),
    true,
  );
  await media.press("ArrowUp");
  assert.equal(await media.inputValue(), "application/json");
  assert.equal(await responsePicker.inputValue(), "1");
  await tab(article, "Response examples").click();
  await tab(article, "500").click();
  await button(article, "View response documentation").click();
  assert.equal(await tab(article, "500").getAttribute("aria-selected"), "true");
  assert.equal(
    await article
      .locator(".vext-docs-field-table.is-two-column:visible")
      .count(),
    1,
  );
  await page.goto(
    base + "/docs#vext-docs-operation-get-structure-response-200",
  );
  await tab(article, "Responses").waitFor();
  assert.equal(await tab(article, "Response examples").count(), 0);

  await page.goto(base + "/docs#vext-docs-operation-get-review");
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await tab(article, "Request examples").click();
  const narrowPicker = article.getByRole("combobox", {
    name: "Choose example",
  });
  await narrowPicker.waitFor();
  assert.equal(
    await narrowPicker.evaluate((node) => getComputedStyle(node).colorScheme),
    "light",
  );
  assert.equal(await narrowPicker.locator("option").count(), 7);
  evidence.mobile = await narrowPicker.evaluate((node) => {
    document.querySelector(".vext-docs-content").scrollTop = 0;
    return {
      width: innerWidth,
      height: innerHeight,
      pickerHeight: Math.round(node.getBoundingClientRect().height),
      previewTop: Math.round(
        node
          .closest(".vext-docs-example-preview")
          .querySelector("pre")
          .getBoundingClientRect().top,
      ),
    };
  });
  assert.ok(evidence.mobile.previewTop < 844, JSON.stringify(evidence.mobile));
  await button(article, "Read full description").click();
  await article.getByText(/End of project description/u).waitFor();
  await button(article, "Collapse description").click();
  await tab(article, "Response examples").click();
  assert.equal(
    await article
      .locator(".vext-docs-response-tabs [role=tab]:visible")
      .count(),
    10,
  );
  const responseExample = article.locator(
    ".vext-docs-example-preview pre:visible",
  );
  const exampleScrollbar = () =>
    responseExample.evaluate((node) => ({
      gutter: node.offsetWidth - node.clientWidth,
      overflow: node.scrollHeight - node.clientHeight,
    }));
  assert.deepEqual(await exampleScrollbar(), { gutter: 0, overflow: 0 });
  await button(article, "second").click();
  await responseExample.scrollIntoViewIfNeeded();
  const mobileExample = await exampleScrollbar();
  assert.equal(mobileExample.gutter, 14);
  assert.ok(mobileExample.overflow > 0);
  evidence.mobile.exampleScrollbar = mobileExample;
  if (process.env.VEXT_DOCS_SCROLLBAR_EVIDENCE) {
    await responseExample.screenshot({
      path: join(
        process.env.VEXT_DOCS_SCROLLBAR_EVIDENCE,
        "response-example-mobile.png",
      ),
    });
  }
  await tab(article, "Request examples").click();
  await button(article, "Use in console").click();
  assert.equal(await article.locator(".vext-docs-reader").isVisible(), false);
  await article.getByText("Back to docs", { exact: true }).click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1680, height: 949 });
  const search = page.locator("#vext-docs-search");
  await search.fill("Local response fixture");
  assert.equal(
    await page.locator("[data-nav-count]").innerText(),
    "Matching 1 / 7 total",
  );
  assert.equal(
    await search.evaluate(
      (node) => getComputedStyle(node.parentElement).outlineWidth,
    ),
    "2px",
  );
  await search.fill("irrelevant filter");
  assert.match(
    await page.locator("[data-nav-count]").innerText(),
    /^Matching 0 \/ 7 total$/u,
  );
  await button(nav, "Clear search").click();
  assert.equal(await search.inputValue(), "");
  assert.equal(await page.locator("[data-nav-count]").innerText(), "7");
  assert.match(await article.innerText(), /Local response fixture/u);

  await page.goto(base + "/docs#view=frontend-route");
  await page
    .getByText("This source does not provide documentation for Pages.", {
      exact: true,
    })
    .waitFor();
  assert.equal(await outline.isVisible(), false);
  await page.goto(base + "/docs#vext-docs-code-service-review-second");
  await outline.getByRole("link", { name: "Usage" }).click();
  assert.match(page.url(), /review-second--section-/u);
  assert.match(
    await nav.locator("[aria-current=location]").innerText(),
    /second/u,
  );
  const usage = page
    .locator("#vext-docs-code-service-review-second .vext-docs-code-section")
    .filter({ hasText: "Usage" });
  await button(usage, "Copy fragment").click();
  assert.equal(await clipboard(), "app.services.review.second;");
  await page.reload();
  assert.match(
    await outline.locator("[aria-current=location]").getAttribute("href"),
    /review-second--section-/u,
  );
  await page.goto(base + "/docs#vext-docs-code-service-review-authored");
  const authored = page.locator("#vext-docs-code-service-review-authored");
  await authored.getByText("Documented examples", { exact: true }).waitFor();
  assert.equal(await button(authored, "Copy fragment").count(), 0);
  await button(authored, "Copy example").click();
  assert.equal(
    await clipboard(),
    'await app.services.review.authored("fixture");',
  );
  await page
    .getByRole("button", { name: "Switch to Chinese", exact: true })
    .click();
  await page.goto(
    base + "/docs#vext-docs-operation-get-structure-response-500",
  );
  await article.getByText("服务器内部错误", { exact: true }).waitFor();
  await page.goto(base + "/docs#vext-docs-operation-get-review-response-500");
  await article.getByText("Project status 500", { exact: true }).waitFor();
  await button(nav, "FixtureModel").click();
  const fields = page.locator(".vext-docs-model-fields");
  await fields.getByRole("columnheader", { name: "主键" }).waitFor();
  assert.match(await fields.innerText(), /fixtureId\s+Int\s+是\s+否/u);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await fields.evaluate((node) => node.scrollWidth > node.clientWidth),
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1680, height: 949 });
  await page.getByRole("button", { name: "切换到英文", exact: true }).click();
  await page.goto(base + "/docs#vext-docs-operation-post-json");
  await tab(article, "Request examples").click();
  assert.equal(
    await article.getByRole("combobox", { name: "Choose example" }).count(),
    0,
  );
  await article
    .locator(".vext-docs-example-name:visible")
    .getByText("application/json", { exact: true })
    .waitFor();
  await button(article, "Try it out").click();
  const bodyInput = dock.getByRole("textbox", {
    name: "Request body",
    exact: true,
  });
  const jsonDraft = JSON.stringify({ plain: "fixture".repeat(1400) });
  await bodyInput.fill(jsonDraft);
  await button(dock, "JSON form").click();
  const formField = dock.getByRole("textbox", { name: "plain", exact: true });
  assert.equal(await formField.inputValue(), JSON.parse(jsonDraft).plain);
  assert.equal(
    await button(dock, "JSON form").getAttribute("aria-pressed"),
    "true",
  );
  await button(dock, "Raw body").click();
  assert.equal(await bodyInput.inputValue(), jsonDraft);
  assert.equal(
    await button(dock, "Raw body").getAttribute("aria-pressed"),
    "true",
  );
  await tab(dock, "Samples").click();
  const sample = dock.locator(".vext-docs-code-sample:visible pre");
  assert.ok(await sample.evaluate((node) => node.clientHeight > 220));
  assert.ok(
    await sample.evaluate(
      (node) =>
        node.scrollHeight > node.clientHeight &&
        node.offsetWidth - node.clientWidth === 14,
    ),
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  assert.equal(
    received.filter(({ category }) => category === "beta").length,
    1,
  );

  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify(
      { status: "PASS", browser: browser.version(), ...evidence },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
