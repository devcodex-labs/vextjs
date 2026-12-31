import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";

const { values } = parseArgs({
  options: {
    reference: { type: "string" },
    requirements: { type: "string" },
    dist: { type: "string" },
    output: { type: "string" },
    control: { type: "string" },
    "font-config": { type: "string" },
    screenshots: { type: "string" },
    focus: { type: "string" },
  },
});
const mode = values.control ?? "candidate";
const focus = values.focus?.split(",");
const origin = "https://vext-visual.invalid";
const referenceIdentity = [
  252406,
  "6191ff5f8c0599ddf90887b559ea68b54980339d0fdafc6916971d8d863cd644",
];
const requirementsIdentity = [
  76321,
  "9ddb43315b31aeb06a82bbd861968ff155dc4e9852e04ea79c27d230de880dec",
];
const approvedFontConfig =
  "b6bb270f2e860dccc65569e4d412c30c2405f4dfe0ef48483f1f0c655acbfaa2";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const report = {
  mode,
  checks: [],
  errors: [],
  states: {},
  uploadAnchorComparisons: [],
};

async function readApproved(path, identity, label) {
  let bytes;
  try {
    if (path) bytes = await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (!bytes) throw new Error(`Missing approved ${label}`);
  const actual = [bytes.length, sha256(bytes)];
  if (actual.some((value, index) => value !== identity[index])) {
    throw new Error(
      `Approved ${label} fingerprint mismatch: ${actual.join(" ")}`,
    );
  }
  return bytes;
}

// The approved HTML runs unchanged outside the repository. The product receives
// only synthetic schema and example data with equivalent UI roles.
const string = { type: "string" };
const record = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});
const objectArray = (properties) => ({
  type: "array",
  items: record(properties),
});
const response = {
  200: {
    description: "Example response",
    content: {
      "application/json": {
        schema: record({ ok: { type: "boolean" } }),
        example: { ok: true },
      },
    },
  },
};
const jsonOperation = (summary, schema, example) => ({
  summary,
  tags: ["Examples"],
  requestBody: {
    required: true,
    content: { "application/json": { schema, example } },
  },
  responses: response,
});
const routes = {
  sign: "/internal/upload/sign",
  confirm: "/internal/upload/confirm",
  upload: "/internal/upload",
  ocr: "/internal/ocr/recognitions",
  auth: "/demo/auth",
};
const spec = {
  openapi: "3.0.3",
  info: { title: "Vext API Docs", version: "1.0.0" },
  servers: [{ url: "/" }],
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
  },
  paths: {
    [routes.sign]: {
      post: jsonOperation(
        "逐项签发临时上传授权",
        record({
          scene: string,
          files: objectArray({
            fileName: string,
            sizeBytes: { type: "integer" },
          }),
        }),
        { scene: "sample", files: [{ fileName: "sample.txt", sizeBytes: 3 }] },
      ),
    },
    [routes.confirm]: {
      post: jsonOperation(
        "核验临时对象并确认上传",
        record({
          scene: string,
          items: objectArray({
            clientFileId: string,
            objectKey: string,
            contentType: string,
            integrityReference: {
              ...string,
              description:
                "A long example description must be readable at the end of this field row.",
            },
          }),
        }),
        {
          scene: "sample",
          items: [
            {
              clientFileId: "sample",
              objectKey: "examples/sample.txt",
              contentType: "text/plain",
              integrityReference: "sample",
            },
          ],
        },
      ),
    },
    [routes.upload]: {
      post: {
        summary: "上传一个 multipart 文件",
        tags: ["Examples"],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: record({
                scene: string,
                file: { type: "string", format: "binary" },
              }),
              example: { scene: "sample", file: "<FILE>" },
            },
          },
        },
        responses: response,
      },
    },
    [routes.ocr]: {
      post: {
        summary: "同步识别单份资料",
        tags: ["Examples"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: record({ model: string }),
              examples: Object.fromEntries(
                ["document", "image", "annotatedFile"].map((name) => [
                  name,
                  { summary: name, value: { model: name } },
                ]),
              ),
            },
          },
        },
        responses: response,
      },
    },
    [routes.auth]: {
      get: {
        summary: "检查鉴权",
        security: [{ bearerAuth: [] }],
        responses: response,
      },
    },
  },
};
const ids = {
  sign: ["DIFF01", "DIFF02", "DIFF07", "DIFF09", "DIFF10", "DIFF23"],
  confirm: ["DIFF11", "DIFF12", "DIFF13", "DIFF15"],
  upload: ["DIFF18", "DIFF19", "DIFF20", "DIFF24"],
};
const multipleAuthSpec = structuredClone(spec);
multipleAuthSpec.servers.push({ url: "https://other-request.invalid" });
Object.assign(multipleAuthSpec.components.securitySchemes, {
  headerKey: { type: "apiKey", in: "header", name: "X-Fixture-Key" },
  queryKey: { type: "apiKey", in: "query", name: "fixture_key" },
});
const expectedAuthSchemes = {
  bearerAuth: ["Header", "Authorization · Bearer"],
  headerKey: ["Header", "X-Fixture-Key"],
  queryKey: ["Query", "fixture_key"],
};
const codeFixture = {
  items: [
    {
      id: "service:fixture.lookup",
      kind: "service",
      title: "Fixture lookup",
      sourceFile: "src/services/fixture.ts",
      summary: "Synthetic documentation entry",
    },
  ],
};
const selectors = {
  ref: {
    header: "header",
    sidebar: "#nav",
    brand: "header .brand",
    search: "#navSearch",
    main: "#content",
    auth: "#authorize",
    title: ".titlebar h1",
    path: "#stick .route",
    primary: "#openDebug",
    menu: "#menu",
    closeNav: "#mobileClose",
    rail: "#tabs",
    tab: "#tabs [aria-selected=true]",
    pre: "#reader .codeCard .src",
    rows: "#fields .table",
    description: "#fields .tr:not(.th) .notes",
    debug: "#debug",
    debugRail: "#dtab",
    closeDebug: "#closeDebug",
    debugHead: "#debug .fixed",
    debugBody: "#dpanel",
    debugFoot: "#dfoot",
    debugTarget: "#debug .fixed .route",
    environment: "#consoleEnv",
    mediaLabel: "#dpanel .gap12 > .split:first-child .tag",
    sceneInput: "#dpanel input#scene",
    searchShell: "#sideStart .input",
    navScope: "#scope",
    navScopeRow: "#sideStart .scopeRow",
    navReset: "#resetFilter",
    navCount: "#navCount",
    navTitle: "#sideStart .navTitle",
    navFold: "#collapse",
    navClear: "#tree #navClear",
    pair: "#pair",
    send: "#manual",
    file: "#dpanel input[type=file]",
  },
  candidate: {
    header: ".vext-docs-header",
    sidebar: "#vext-docs-sidebar",
    brand: ".vext-docs-brand",
    search: "#vext-docs-sidebar input[type=search], #vext-docs-search",
    main: ".vext-docs-content",
    auth: "#vext-docs-auth summary, #vext-docs-authorize",
    title: ".vext-docs-operation .vext-docs-summary",
    path: ".vext-docs-operation-route",
    primary:
      ".vext-docs-operation-route button.vext-docs-primary-button, .vext-docs-operation-route > button:last-child",
    menu: "#vext-docs-mobile-nav-toggle",
    closeNav: "#vext-docs-mobile-nav-toggle",
    rail: ".vext-docs-reader-bar > .vext-docs-tablist, .vext-docs-reader-tabs > .vext-docs-tablist",
    tab: ".vext-docs-reader-bar > .vext-docs-tablist [aria-selected=true], .vext-docs-reader-tabs > .vext-docs-tablist [aria-selected=true]",
    pre: ".vext-docs-reader .vext-docs-example-preview pre",
    rows: ".vext-docs-reading-columns .vext-docs-table-wrap",
    description: ".vext-docs-reading-columns tbody tr td:last-child",
    debug: ".vext-docs-console-dock:not([hidden]), .vext-docs-tryout[open]",
    debugRail:
      ".vext-docs-console-fixed > .vext-docs-tablist, .vext-docs-tryout-tabs > .vext-docs-tablist",
    closeDebug: ".vext-docs-tryout[open] > summary",
    debugHead: ".vext-docs-console-fixed",
    debugBody: ".vext-docs-console-body",
    debugFoot: ".vext-docs-tryout-actions",
    debugTarget: ".vext-docs-console-route",
    environment: ".vext-docs-console-summary",
    mediaLabel: ".vext-docs-body-media > code",
    sceneInput: ".vext-docs-request-fields input[name=scene]",
    searchShell: ".vext-docs-search-box",
    navScope: "[data-search-scope]",
    navScopeRow: ".vext-docs-search-tools",
    navReset: ".vext-docs-nav-reset",
    navCount: "[data-nav-count]",
    navTitle: ".vext-docs-nav-heading",
    navFold: "[data-nav-collapse]",
    navClear: ".vext-docs-nav-empty-clear",
    pair: "[data-pair]",
    send: ".vext-docs-tryout-actions button.vext-docs-primary-button, .vext-docs-tryout-actions > button:first-child",
    file: ".vext-docs-tryout input[type=file]",
  },
};
const states = [
  {
    name: "desktop-dark",
    operation: "sign",
    width: 1440,
    height: 900,
    lang: "zh-CN",
    theme: "dark",
  },
  {
    name: "desktop-compact",
    operation: "sign",
    width: 1440,
    height: 900,
    lang: "zh-CN",
    theme: "dark",
    density: "compact",
  },
  {
    name: "mobile-en",
    operation: "sign",
    width: 390,
    height: 844,
    lang: "en",
    theme: "light",
  },
  {
    name: "mobile-zh",
    operation: "sign",
    width: 390,
    height: 844,
    lang: "zh-CN",
    theme: "dark",
  },
  {
    name: "confirm-fixed",
    operation: "confirm",
    width: 1440,
    height: 900,
    lang: "zh-CN",
    theme: "dark",
    sidebar: 288,
  },
  {
    name: "upload-desktop",
    operation: "upload",
    width: 1440,
    height: 900,
    lang: "zh-CN",
    theme: "dark",
  },
  {
    name: "upload-mobile",
    operation: "upload",
    width: 390,
    height: 844,
    lang: "en",
    theme: "light",
  },
  {
    name: "upload-mobile-zh",
    operation: "upload",
    width: 390,
    height: 844,
    lang: "zh-CN",
    theme: "light",
  },
  {
    name: "upload-mobile-narrow",
    operation: "upload",
    width: 335,
    height: 844,
    lang: "zh-CN",
    theme: "dark",
  },
  {
    name: "upload-mobile-dark",
    operation: "upload",
    width: 390,
    height: 844,
    lang: "zh-CN",
    theme: "dark",
  },
  {
    name: "upload-mobile-narrow-en",
    operation: "upload",
    width: 335,
    height: 844,
    lang: "en",
    theme: "light",
  },
];

// Match the prototype's description width and four Body choices with isolated values
// for the first-glyph gate. The separate screenshots keep the default synthetic fixture.
const matchedSpec = structuredClone(spec);
const matchedSign = matchedSpec.paths[routes.sign].post;
matchedSign.description =
  "合法批次中的个别文件可拒绝，未拒绝项返回签名和请求头。";
const matchedMedia = matchedSign.requestBody.content["application/json"];
const single = matchedMedia.example;
delete matchedMedia.example;
matchedMedia.examples = Object.fromEntries(
  [
    ["one", "单文件签发"],
    ["batch", "批量签发"],
    ["restricted", "部分拒绝"],
    ["missing", "缺少文件名"],
  ].map(([key, summary]) => [
    key,
    {
      summary,
      value: { ...single, scene: "example-project-name" },
    },
  ]),
);
const matchedStates = states
  .filter(({ name }) => name === "desktop-dark" || name === "mobile-zh")
  .map((state) => ({ ...state, name: "matched-" + state.name, matched: true }));
const matchedUploadSpec = structuredClone(spec);
matchedUploadSpec.paths[routes.upload].post.description =
  "文件限制 50 MiB，表单封装有独立预算。";
const matchedEnglishUploadSpec = structuredClone(matchedUploadSpec);
Object.assign(matchedEnglishUploadSpec.paths[routes.upload].post, {
  summary: "Upload a file",
  description:
    "One multipart file up to 50 MiB. Form overhead has a separate limit.",
});
const matchedUploadStates = states
  .filter(({ name }) => ["upload-mobile", "upload-mobile-zh"].includes(name))
  .map((state) => ({
    ...state,
    name: "matched-" + state.name,
    matchedUpload: true,
  }));

const longFormSpec = structuredClone(spec);
const longForm =
  longFormSpec.paths[routes.upload].post.requestBody.content[
    "multipart/form-data"
  ].schema;
for (let index = 0; index < 24; index++) {
  longForm.properties["optionalField" + index] = string;
}
const scrollState = {
  ...states.find(({ name }) => name === "upload-desktop"),
  name: "long-dock",
  longForm: true,
};
const inlineScrollState = {
  ...states.find(({ name }) => name === "upload-mobile-narrow"),
  name: "long-inline",
  longForm: true,
};

const breakpointStates = [
  [1722, 893],
  [1650, 820],
  [1400, 900],
  [1280, 900],
  [1279, 900],
  [1100, 820],
  [981, 820],
  [980, 820],
  [844, 390],
  [720, 820],
  [566, 820],
  [565, 820],
  [380, 844],
  [365, 844],
  [335, 844],
].map(([width, height]) => ({
  name: "breakpoint-" + width,
  operation: "sign",
  width,
  height,
  lang: width % 2 ? "en" : "zh-CN",
  theme: width % 2 ? "light" : "dark",
  basicOnly: true,
}));

const ready = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((transition) => transition.finished),
    );
  });
const shown = (page, selector) =>
  page.locator(selector).filter({ visible: true }).first();

async function measure(page, roles) {
  return page.evaluate((map) => {
    const visible = (element) =>
      element.getClientRects().length &&
      getComputedStyle(element).visibility !== "hidden";
    const rect = (element) => {
      const r = element.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((x) => Math.round(x * 10) / 10);
    };
    const result = {
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      background: getComputedStyle(document.body).backgroundColor,
    };
    const entries = Object.entries(map);
    for (const [name, selector] of entries) {
      const items = [...document.querySelectorAll(selector)].filter(visible);
      const element =
        name === "rows"
          ? items.sort((a, b) => b.scrollHeight - a.scrollHeight)[0]
          : items[0];
      if (!element) {
        result[name] = null;
        continue;
      }
      const style = getComputedStyle(element);
      result[name] = {
        rect: rect(element),
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        parent:
          element.parentElement.id ||
          element.parentElement.className ||
          element.parentElement.tagName,
        css: Object.fromEntries(
          [
            "backgroundColor",
            "color",
            "borderRadius",
            "borderTopWidth",
            "borderBottomWidth",
            "fontSize",
            "fontWeight",
            "lineHeight",
            "padding",
            "paddingInlineStart",
            "paddingInlineEnd",
            "display",
            "position",
            "overflowY",
            "outlineWidth",
            "outlineOffset",
            "marginTop",
            "marginBottom",
            "gap",
            "alignItems",
          ].map((property) => [property, style[property]]),
        ),
      };
      const m = result[name];
      if (name === "searchShell")
        m.parts = [...element.children].map((child) =>
          child.tagName.toLowerCase(),
        );
      if (name === "rail" || name === "debugRail") {
        const tabs = [...element.querySelectorAll("[role=tab]")].filter(
          visible,
        );
        m.rows = new Set(
          tabs.map((tab) => Math.round(tab.getBoundingClientRect().top)),
        ).size;
        m.active = tabs.filter(
          (tab) => tab.getAttribute("aria-selected") === "true",
        ).length;
      }
      if (name === "file") {
        m.label = element.closest("label")?.innerText.trim();
        m.selected = element.files.length;
        const button = getComputedStyle(element, "::file-selector-button");
        const canvas = new OffscreenCanvas(1, 1).getContext("2d");
        const color = (value) => {
          canvas.fillStyle = "transparent";
          canvas.fillStyle = value.trim();
          return canvas.fillStyle;
        };
        m.nativeButton = {
          padding: button.padding,
          lineHeight: button.lineHeight,
          borderWidth: button.borderTopWidth,
          borderStyle: button.borderTopStyle,
          radius: button.borderRadius,
          text: color(button.color),
          background: color(button.backgroundColor),
          border: color(button.borderTopColor),
          themeText: color(style.getPropertyValue("--vext-text")),
          themeBackground: color(style.getPropertyValue("--vext-panel-soft")),
          themeBorder: color(style.getPropertyValue("--vext-line")),
        };
      }
      if (name === "pre") {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const i = node.data.search(/\S/u);
          if (i < 0) continue;
          const glyph = document.createRange();
          glyph.setStart(node, i);
          glyph.setEnd(node, i + 1);
          m.firstGlyph = rect(glyph);
          break;
        }
      }
    }
    const top = document.querySelector(map.header);
    const side = document.querySelector(map.sidebar);
    const main = document.querySelector(map.main);
    result.structure = {
      brandInHeader: Boolean(top?.querySelector(map.brand)),
      searchInSidebar: Boolean(side?.querySelector(map.search)),
      headerInMain: Boolean(main?.contains(top)),
      scrollTop: main?.scrollTop,
      scrollLimit: main && main.scrollHeight - main.clientHeight,
      visibleSearches: [
        ...document.querySelectorAll("input[type=search]"),
      ].filter((el) => visible(el) && (top?.contains(el) || side?.contains(el)))
        .length,
    };
    return result;
  }, roles);
}

async function capture(
  browser,
  state,
  type,
  reference,
  candidate,
  dropControl = false,
) {
  const roles = selectors[type];
  const effectiveOrigin = state.matchedUpload
    ? "http://127.0.0.1:10033"
    : origin;
  const fixture = state.multipleAuth
    ? multipleAuthSpec
    : state.longForm
      ? longFormSpec
      : state.matchedUpload
        ? state.lang === "en"
          ? matchedEnglishUploadSpec
          : matchedUploadSpec
        : state.matched
          ? matchedSpec
          : spec;
  const config = state.matchedUpload
    ? {
        ...candidate.config,
        tryItOut: { ...candidate.config.tryItOut, customServer: false },
      }
    : state.multipleAuth
      ? {
          ...candidate.config,
          sources: [
            { id: "first", label: "Fixture docs A", default: true },
            { id: "second", label: "Fixture docs B" },
          ],
        }
      : candidate.config;
  const context = await browser.newContext({
    viewport: { width: state.width, height: state.height },
    colorScheme: state.theme,
    locale: state.lang,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
  });
  const unexpected = [];
  let writes = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") writes++;
    const output =
      url.origin === effectiveOrigin &&
      request.method() === "GET" &&
      {
        "/docs": [type === "ref" ? reference : candidate.shell, "text/html"],
        "/_vext/docs/app.js": [candidate.js, "application/javascript"],
        "/_vext/docs/style.css": [candidate.css, "text/css"],
        "/_vext/docs/config.json": [JSON.stringify(config), "application/json"],
        "/_vext/docs/openapi.json": [
          JSON.stringify(fixture),
          "application/json",
        ],
        "/openapi.json": [JSON.stringify(fixture), "application/json"],
        "/_vext/docs/code.json": [
          JSON.stringify(codeFixture),
          "application/json",
        ],
      }[url.pathname];
    if (output) {
      await route.fulfill({
        body: output[0],
        contentType: `${output[1]}; charset=utf-8`,
      });
    } else if (
      url.origin === origin &&
      request.method() === "GET" &&
      url.pathname.endsWith("favicon.svg")
    ) {
      await route.fulfill({ status: 204 });
    } else {
      unexpected.push("request");
      await route.abort();
    }
  });
  await context.addInitScript(({ lang, theme, density, sidebar }) => {
    localStorage.setItem("vext:preview:1.9:language", lang);
    localStorage.setItem("vext:preview:1.9:theme", theme);
    localStorage.setItem("vext:preview:1.9:density", density ?? "comfortable");
    localStorage.setItem("vext-docs-language:/docs", lang);
    localStorage.setItem("vext-docs-theme", theme);
    localStorage.setItem("vext-docs-density", density ?? "comfortable");
    if (sidebar) {
      localStorage.setItem("vext:preview:1.9:side", String(sidebar));
      localStorage.setItem("vext-docs-sidebar-width", String(sidebar));
    }
  }, state);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on("pageerror", () => unexpected.push("pageerror"));
  page.on("dialog", (dialog) => {
    unexpected.push("dialog");
    void dialog.dismiss();
  });
  try {
    const method = state.operation === "auth" ? "get" : "post";
    const path = routes[state.operation];
    const anchor = `vext-docs-operation-${method}-${path.slice(1).replaceAll("/", "-")}`;
    await page.goto(`${effectiveOrigin}/docs#${anchor}`);
    await page.waitForFunction(
      ({ selector, path }) => {
        const node = document.querySelector(selector);
        return node?.getClientRects().length && node.textContent.includes(path);
      },
      { selector: roles.path, path },
    );
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector("#content, .vext-docs-content")?.scrollTo(0, 0);
    });
    await ready(page);
    const screenshot = async (name) => {
      if (!values.screenshots) return;
      await page.evaluate(() => document.activeElement?.blur?.());
      await ready(page);
      const screenshotName = type === "ref" ? "reference-" + name : name;
      const file = resolve(values.screenshots, screenshotName + ".png");
      const image = await page.screenshot({
        path: file,
        animations: "disabled",
      });
      const session = await context.newCDPSession(page);
      let fonts = [];
      try {
        await session.send("DOM.enable");
        await session.send("CSS.enable");
        const { root } = await session.send("DOM.getDocument");
        const selector = name.endsWith("-directory")
          ? roles.navTitle
          : name.includes("-authorization")
            ? "#vext-docs-auth h2"
            : name.endsWith("-overview") || name.endsWith("-code-entry")
              ? roles.navTitle
              : roles.title;
        const { nodeIds } = await session.send("DOM.querySelectorAll", {
          nodeId: root.nodeId,
          selector: selector + ", " + selector + " span",
        });
        for (const nodeId of nodeIds) {
          const data = await session.send("CSS.getPlatformFontsForNode", {
            nodeId,
          });
          fonts.push(...data.fonts);
        }
        if (
          state.lang === "zh-CN" &&
          report.fontConfig === approvedFontConfig
        ) {
          assert.ok(
            fonts.some(
              ({ familyName, glyphCount }) =>
                familyName === "WenQuanYi Micro Hei" && glyphCount > 0,
            ),
            "Approved CJK platform font missing in " + screenshotName,
          );
        }
      } finally {
        await session.detach();
      }
      (report.screenshots ||= {})[screenshotName] = {
        bytes: image.length,
        sha256: sha256(image),
        fonts: fonts.map(({ familyName, glyphCount }) => ({
          familyName,
          glyphCount,
        })),
      };
    };
    if (dropControl)
      await shown(page, roles.auth).evaluate((element) => element.remove());
    const basic = await measure(page, roles);
    const out = { basic };
    if (state.operation === "sign" && !state.density && !state.basicOnly) {
      await shown(page, roles.rail).getByRole("tab").nth(1).click();
      if (type === "candidate") {
        const body = page
          .getByRole("button", { name: "application/json", exact: true })
          .filter({ visible: true });
        if (await body.count()) await body.first().click();
      }
      await ready(page);
      out.example = await measure(page, roles);
      if (state.name === "matched-desktop-dark")
        await screenshot("desktop-dark-multiple-examples");
      if (state.name === "desktop-dark" || state.name === "mobile-en") {
        await screenshot(state.name + "-sign-request");
        const fourth = shown(page, roles.rail).getByRole("tab").nth(3);
        await fourth.click();
        await ready(page);
        out.response = await measure(page, roles);
        await screenshot(state.name + "-sign-response");
      }
    }
    if (state.operation === "upload") {
      await shown(page, roles.primary).click();
      await ready(page);
      out.open = await measure(page, roles);
      if (type === "candidate" && state.longForm) {
        if (state.width >= 1280) {
          const body = shown(page, roles.debugBody);
          out.longDock = await body.evaluate((node) => {
            node.scrollTop = 200;
            return node.scrollHeight > node.clientHeight && node.scrollTop > 0;
          });
          await ready(page);
          out.scrolled = await measure(page, roles);
          await body.evaluate((node) => {
            node.scrollTop = 0;
          });
        } else {
          const latest = page.locator('input[name="optionalField23"]');
          await latest.focus();
          await ready(page);
          out.longInline = await latest.evaluate((node) => {
            const main = node.closest("main");
            const footer = main.querySelector(".vext-docs-tryout-actions");
            const bounds = node.getBoundingClientRect();
            return {
              scrollTop: main.scrollTop,
              focus: node === document.activeElement,
              fieldBottom: bounds.bottom,
              footerTop: footer.getBoundingClientRect().top,
            };
          });
          await shown(page, roles.main).evaluate((node, top) => {
            node.scrollTop = top;
          }, out.open.structure.scrollTop);
        }
      }
      const file = shown(page, roles.file);
      await file.setInputFiles({
        name: "example.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("fixture"),
      });
      await ready(page);
      out.selected = await measure(page, roles);
      out.selected.uploadFlow = await page.evaluate((ref) => {
        const selectors = ref
          ? {
              document: "#inside",
              titlebar: ".titlebar",
              title: ".titlebar h1",
              breadcrumb: ".crumb",
              description: ".desc",
              sticky: "#stick",
              controls: "#debug .fixed .split",
              address: "#durl",
              form: "#dpanel > .gap12",
              fileStatus: "#fileInfo",
            }
          : {
              document: ".vext-docs-document",
              titlebar: ".vext-docs-titlebar",
              title: ".vext-docs-titlebar h1",
              breadcrumb: ".vext-docs-breadcrumb",
              description: ".vext-docs-operation-header .vext-docs-code-desc",
              sticky: ".vext-docs-reader-tabs",
              controls: ".vext-docs-console-title",
              address: ".vext-docs-tryout-target",
              form: ".vext-docs-request-fields",
              fileStatus: ".vext-docs-file-summary[role=status]",
            };
        const box = (node) => {
          const r = node.getBoundingClientRect();
          const css = getComputedStyle(node);
          return {
            y: r.y,
            height: r.height,
            width: r.width,
            padding: css.padding,
            margin: css.margin,
            lineHeight: css.lineHeight,
            fontSize: css.fontSize,
            scrollHeight: node.scrollHeight,
            offsetTop: node.offsetTop,
          };
        };
        return Object.fromEntries(
          Object.entries(selectors).map(([label, selector]) => {
            const node = document.querySelector(selector);
            if (!node) return [label, null];
            const info = box(node);
            if (label === "title" || label === "description")
              info.text = node.textContent.trim();
            if (label === "form") {
              info.children = [...node.children].map((child) => ({
                tag: child.tagName,
                ...box(child),
              }));
            }
            if (label === "address") {
              const walker = document.createTreeWalker(
                node,
                NodeFilter.SHOW_TEXT,
              );
              const rows = new Map();
              for (
                let text = walker.nextNode();
                text;
                text = walker.nextNode()
              ) {
                const range = document.createRange();
                for (let i = 0; i < text.length; i++) {
                  range.setStart(text, i);
                  range.setEnd(text, i + 1);
                  const top = Math.round(range.getBoundingClientRect().top);
                  rows.set(top, (rows.get(top) || "") + text.data[i]);
                }
              }
              info.lines = [...rows.values()];
              info.text = node.textContent;
            }
            return [label, info];
          }),
        );
      }, type === "ref");
      await screenshot(state.name + "-file-selected");
      const initial = await file.elementHandle();
      if (type === "candidate" && state.width < 981) {
        const address = out.selected.uploadFlow.address;
        await context.grantPermissions(["clipboard-read", "clipboard-write"], {
          origin: effectiveOrigin,
        });
        await page
          .locator(".vext-docs-console-route .vext-docs-copy-button")
          .click();
        out.copiedAddressMatches = await page.evaluate(
          async (url) => (await navigator.clipboard.readText()) === url,
          address.text,
        );
        assert.equal(out.copiedAddressMatches, true);
        await shown(page, roles.closeDebug).click();
        await ready(page);
        out.returned = await measure(page, roles);
        await shown(page, roles.primary).click();
        await ready(page);
        out.reopened = await measure(page, roles);
        out.reopened.sameInput = await file.evaluate(
          (element, previous) => element === previous,
          initial,
        );
        await screenshot(state.name + "-file-reopened");
        const sample = page
          .locator(".vext-docs-body-examples button:visible")
          .first();
        if (await sample.count()) {
          await sample.click();
          await ready(page);
          assert.equal(
            await shown(page, roles.sceneInput).inputValue(),
            "sample",
          );
          assert.equal(
            await file.evaluate(
              (element, previous) =>
                element === previous && element.files.length === 1,
              initial,
            ),
            true,
          );
        }
      }
      await page.setViewportSize({
        width: state.width > 1279 ? 390 : 1440,
        height: 900,
      });
      await ready(page);
      out.fileResize = {
        same: await file.evaluate(
          (element, previous) => element === previous,
          initial,
        ),
        selected: await file.evaluate((element) => element.files.length),
        debug: (await measure(page, roles)).debug,
      };
      await initial.dispose();
    }
    if (["desktop-dark", "mobile-zh", "mobile-en"].includes(state.name)) {
      const nav = type === "ref" ? "#tree" : "#vext-docs-nav";
      if (state.width <= 980) {
        await shown(page, roles.menu).click();
        await ready(page);
      }
      const count = async () =>
        Number(await shown(page, roles.navCount).textContent());
      const scope = shown(page, roles.navScope);
      const input = shown(page, roles.search);
      const reset = shown(page, roles.navReset);
      const fold = shown(page, roles.navFold);
      const categories = {
        all: type === "ref" ? "" : "all",
        service: type === "ref" ? "Services" : "service",
      };
      const leaf = type === "ref" ? ".entry" : ".vext-docs-nav-leaf";
      const all = {
        count: await count(),
        scope: await scope.locator("option:checked").textContent(),
        reset: await reset.textContent(),
        clear: await page.locator(roles.navClear).count(),
        dimensions: await measure(page, roles),
      };
      await screenshot(state.name + "-directory");
      await scope.selectOption(categories.service);
      const scoped = {
        count: await count(),
        keyword: await input.inputValue(),
      };
      await reset.click();
      await input.fill("/internal/upload/sign");
      const found = {
        count: await count(),
        clear: await page.locator(roles.navClear).count(),
      };
      await input.fill("no-docs-visual-test-match-787");
      const empty = {
        count: await count(),
        clear: await page.locator(roles.navClear).count(),
      };
      await shown(page, roles.navClear).click();
      const restored = {
        count: await count(),
        keyword: await input.inputValue(),
        focus: await input.evaluate((node) => node === document.activeElement),
      };
      await fold.click();
      const folded = await page.locator(nav + " " + leaf + ":visible").count();
      await fold.click();
      const reopened = await page
        .locator(nav + " " + leaf + ":visible")
        .count();
      await reset.click();
      out.navigation = {
        all,
        scoped,
        found,
        empty,
        restored,
        folded,
        reopened,
      };
      if (state.width > 980) {
        const separator = shown(
          page,
          type === "ref" ? "#resizer" : "#vext-docs-resizer",
        );
        for (let i = 0; i < 6; i++) await separator.press("ArrowLeft");
        out.navigation.narrow = await measure(page, roles);
        await separator.dblclick();
      }
      const focus =
        type === "ref"
          ? [nav + " .overview", nav + " .entry.selected"]
          : [
              nav + " .vext-docs-nav-button",
              nav + " .vext-docs-nav-leaf[aria-current=location]",
              nav + " .vext-docs-nav-caret-button",
            ];
      out.focus = [];
      await page.keyboard.press("Tab");
      for (const selector of focus) {
        const element = shown(page, selector);
        if (!(await element.count())) continue;
        await element.focus();
        out.focus.push(
          await element.evaluate((node) => {
            const style = getComputedStyle(node);
            return [
              node === document.activeElement,
              style.outlineWidth,
              style.outlineOffset,
            ];
          }),
        );
      }
      const overview = shown(
        page,
        type === "ref"
          ? "#tree .overview"
          : "#vext-docs-nav .vext-docs-nav-button",
      );
      await overview.click();
      await ready(page);
      const grid = shown(
        page,
        type === "ref" ? "#reference .catGrid" : ".vext-docs-overview-grid",
      );
      out.overview = await grid.evaluate(
        (node) => getComputedStyle(node).gridTemplateColumns.split(" ").length,
      );
      if (type === "candidate" && state.name === "desktop-dark") {
        await screenshot("desktop-dark-overview");
        await grid.getByRole("button", { name: /^服务\s+1$/u }).click();
        const code = shown(page, "article.vext-docs-code-item");
        await code.waitFor();
        out.codeEntry = await code.evaluate((node) => {
          const style = getComputedStyle(node);
          const panel = node.closest(".vext-docs-panel");
          const outline = document.querySelector(".vext-docs-outline");
          const panelStyle = getComputedStyle(panel);
          return {
            title: node.querySelector(".vext-docs-code-title")?.textContent,
            shadow: style.boxShadow,
            transform: style.transform,
            panelBackground: panelStyle.backgroundColor,
            panelBorder: panelStyle.borderTopWidth,
            outlineAlongside:
              outline.getBoundingClientRect().top <
              node.getBoundingClientRect().bottom,
          };
        });
        assert.equal(out.codeEntry.title, "Fixture lookup");
        assert.equal(out.codeEntry.shadow, "none");
        assert.equal(out.codeEntry.transform, "none");
        assert.equal(out.codeEntry.panelBackground, "rgba(0, 0, 0, 0)");
        assert.equal(out.codeEntry.panelBorder, "0px");
        assert.equal(out.codeEntry.outlineAlongside, true);
        assert.equal(
          await code
            .getByRole("button", { name: "复制源码路径", exact: true })
            .count(),
          1,
        );
        assert.equal(
          await code
            .getByRole("button", { name: "复制片段", exact: true })
            .count(),
          1,
        );
        await screenshot("desktop-dark-code-entry");
      }
      await page.goto(effectiveOrigin + "/docs#" + anchor);
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.getClientRects().length,
        roles.path,
      );
    }
    if (state.operation === "auth") {
      await shown(page, roles.auth).click();
      await ready(page);
      const cards = page.locator("#vext-docs-auth .vext-docs-credential");
      const schemes = state.expectedSchemes;
      assert.equal(
        await cards.count(),
        Object.keys(schemes).length,
        "Unexpected number of authorization cards",
      );
      const danger = shown(page, ".vext-docs-auth-clear");
      out.authorize = await page.locator("#vext-docs-auth").evaluate((node) => {
        const cards = [...node.querySelectorAll(".vext-docs-credential")];
        const all = node.querySelector(".vext-docs-auth-clear");
        const tabs = node.parentElement.querySelector(
          ".vext-docs-preference-tabs",
        );
        const bounds = (element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [x, y, width, height];
        };
        const style = (element) => {
          const s = getComputedStyle(element);
          return {
            background: s.backgroundColor,
            color: s.color,
            border: s.borderTopColor,
            padding: s.padding,
            opacity: s.opacity,
          };
        };
        return {
          openPanels: [
            ...document.querySelectorAll(
              "#vext-docs-preferences .vext-docs-preference-panel",
            ),
          ].filter((x) => x.getClientRects().length).length,
          passwordInputs: node.querySelectorAll("input[type=password]").length,
          overflow: node.scrollWidth - node.clientWidth,
          preferenceTabs: {
            rows: new Set(
              [...tabs.querySelectorAll("button:not([hidden])")].map(
                (button) => bounds(button)[1],
              ),
            ).size,
            overflow: tabs.scrollWidth - tabs.clientWidth,
            closeAbove:
              node.querySelector("summary").getBoundingClientRect().bottom <=
              tabs.getBoundingClientRect().top,
          },
          columns: getComputedStyle(
            node.querySelector(".vext-docs-preference-grid"),
          ).gridTemplateColumns.split(" ").length,
          danger: {
            bounds: bounds(all),
            style: style(all),
            outside: !all.closest(".vext-docs-credential"),
          },
          cards: cards.map((box) => {
            const apply = box.querySelector(".vext-docs-auth-apply");
            const clear = box.querySelector(".vext-docs-auth-single-clear");
            return {
              scheme: box.querySelector("strong").textContent,
              place: box.querySelector(".vext-docs-credential-place")
                .textContent,
              label: box.querySelector("label > span").textContent.trim(),
              overflow: box.scrollWidth - box.clientWidth,
              contained:
                apply.getBoundingClientRect().left >=
                  box.getBoundingClientRect().left &&
                clear.getBoundingClientRect().right <=
                  box.getBoundingClientRect().right,
              bottom: box.getBoundingClientRect().bottom,
              apply: bounds(apply),
              clear: bounds(clear),
              applyStyle: style(apply),
              clearStyle: style(clear),
              disabled: [apply.disabled, clear.disabled],
            };
          }),
        };
      });
      assert.equal(out.authorize.openPanels, 1);
      assert.equal(out.authorize.passwordInputs, Object.keys(schemes).length);
      assert.deepEqual(
        Object.fromEntries(
          out.authorize.cards.map(({ scheme, place, label }) => [
            scheme,
            [place.toLowerCase(), label],
          ]),
        ),
        Object.fromEntries(
          Object.entries(schemes).map(([scheme, [place, label]]) => [
            scheme,
            [place.toLowerCase(), label],
          ]),
        ),
      );
      assert.ok(out.authorize.overflow <= 1);
      assert.deepEqual(out.authorize.preferenceTabs, {
        rows: 1,
        overflow: 0,
        closeAbove: true,
      });
      assert.equal(out.authorize.columns, state.width < 830 ? 1 : 2);
      assert.ok(out.authorize.danger.outside);
      assert.ok(
        out.authorize.cards.every(
          (card) =>
            card.overflow <= 1 &&
            card.contained &&
            card.apply[1] === card.clear[1] &&
            card.bottom <= out.authorize.danger.bounds[1] &&
            card.applyStyle.background !== card.clearStyle.background &&
            card.disabled.every(Boolean),
        ),
      );
      assert.equal(await danger.isDisabled(), true);
      for (let index = 0; index < (await cards.count()); index++) {
        const card = cards.nth(index);
        await card.locator("input").fill("synthetic-local-only-" + index);
        await card.locator(".vext-docs-auth-apply").click();
        assert.equal(await card.locator("input").inputValue(), "");
      }
      assert.equal(await danger.isEnabled(), true);
      const configured = () =>
        page
          .locator("#vext-docs-auth [data-configured]")
          .evaluateAll((nodes) =>
            nodes.map((node) => node.dataset.configured === "true"),
          );
      assert.deepEqual(
        await configured(),
        Object.keys(schemes).map(() => true),
      );
      const summary = await page
        .locator("#vext-docs-auth .vext-docs-preference-card p")
        .textContent();
      assert.match(
        summary,
        state.lang === "zh-CN" ? /尚未验证/u : /Not verified/u,
      );
      out.authorize.configuredSummary = summary;
      await screenshot(state.name + "-authorization");
      if (Object.keys(schemes).length === 3) {
        await danger.evaluate((node) => {
          const main = node.closest("main");
          const port = main.getBoundingClientRect();
          main.scrollTop +=
            node.getBoundingClientRect().top - (port.top + port.height * 0.65);
        });
        await screenshot(state.name + "-authorization-scrolled");
        await cards.first().locator(".vext-docs-auth-single-clear").click();
        assert.equal(
          await cards
            .first()
            .locator(".vext-docs-credential-state")
            .getAttribute("data-configured"),
          "false",
        );
        assert.equal(
          await cards
            .nth(1)
            .locator(".vext-docs-credential-state")
            .getAttribute("data-configured"),
          "true",
        );
        assert.deepEqual(await configured(), [false, true, true]);
      }
      await danger.click();
      assert.equal(await danger.isDisabled(), true);
      assert.equal(
        out.authorize.cards.length,
        await page
          .locator(".vext-docs-credential-state[data-configured=false]")
          .count(),
      );
      const preferences = page.locator(".vext-docs-preference-tabs");
      const authorization =
        state.lang === "zh-CN" ? "鉴权方式" : "Authorization";
      const server = state.lang === "zh-CN" ? "请求服务" : "Request server";
      const serverField = state.lang === "zh-CN" ? "请求服务" : "Server";
      {
        await preferences
          .getByRole("tab", { name: authorization, exact: true })
          .press("ArrowRight");
        await preferences
          .getByRole("tab", {
            name: server,
            exact: true,
            selected: true,
          })
          .waitFor();
        await page
          .locator("#vext-docs-server-settings")
          .getByRole("combobox", { name: serverField, exact: true })
          .waitFor();
        await preferences
          .getByRole("tab", { name: server, exact: true })
          .press("ArrowLeft");
        await preferences
          .getByRole("tab", {
            name: authorization,
            exact: true,
            selected: true,
          })
          .waitFor();
        await page.keyboard.press("Escape");
        await page.waitForFunction(
          () => document.activeElement?.id === "vext-docs-authorize",
        );
      }
      if (Object.keys(schemes).length === 3) {
        const authTrigger = shown(page, roles.auth);
        const firstInput = cards.first().locator("input");
        const serverTab = preferences.getByRole("tab", {
          name: server,
          exact: true,
        });
        const authTab = preferences.getByRole("tab", {
          name: authorization,
          exact: true,
        });
        const serverPanel = page.locator("#vext-docs-server-settings");
        await authTrigger.click();
        await firstInput.fill("fixture-target-scope");
        await firstInput.press("Enter");
        assert.deepEqual(await configured(), [true, false, false]);
        await serverTab.click();
        await serverPanel
          .getByRole("combobox", { name: serverField, exact: true })
          .selectOption("https://other-request.invalid");
        await authTab.click();
        assert.deepEqual(await configured(), [false, false, false]);
        await firstInput.fill("fixture-source-scope");
        await firstInput.press("Enter");
        assert.deepEqual(await configured(), [true, false, false]);
        await serverTab.click();
        await serverPanel
          .getByRole("button", { name: "Fixture docs B", exact: true })
          .click();
        await page
          .locator('.vext-docs-source-switcher button[aria-pressed="true"]')
          .filter({ hasText: "Fixture docs B" })
          .waitFor({ state: "attached" });
        await authTrigger.click();
        assert.deepEqual(await configured(), [false, false, false]);
        out.authorize.scopeIsolation = { target: true, source: true, writes };
      }
      assert.equal(writes, 0);
    }
    out.transport = { writes, unexpected };
    return out;
  } finally {
    await context.close();
  }
}

function recordCheck(
  state,
  ui,
  diffs,
  name,
  expected,
  actual,
  compare = Object.is,
) {
  const missing = expected == null || actual == null;
  report.checks.push({
    state,
    ui,
    diffs,
    name,
    expected,
    actual,
    status: missing
      ? "missing-control"
      : compare(expected, actual)
        ? "pass"
        : "fail",
  });
}

function compare(state, reference, candidate) {
  const add = (ui, diffs, name, expected, actual, comparator) =>
    recordCheck(state.name, ui, diffs, name, expected, actual, comparator);
  const ref = reference.basic;
  const cand = candidate.basic;
  const close = (expected, actual) => Math.abs(expected - actual) <= 1;
  for (const [key, properties] of [
    ["auth", ["padding", "lineHeight", "borderRadius"]],
    ["menu", ["padding", "borderRadius", "fontSize"]],
    ["title", ["fontSize"]],
  ]) {
    for (const property of properties) {
      add(
        "UI02",
        ["DIFF23"],
        key + " computed " + property,
        ref[key]?.css[property] ?? null,
        cand[key]?.css[property] ?? null,
      );
    }
  }
  if (state.density) {
    add(
      "UI08",
      ["DIFF09"],
      "compact route padding",
      ref.path.css.padding,
      cand.path.css.padding,
    );
  }
  if (["sign", "confirm"].includes(state.operation) && ref.rows && cand.rows) {
    add(
      "UI11",
      ["DIFF12"],
      "field table outer frame",
      ref.rows.css.borderTopWidth,
      cand.rows.css.borderTopWidth,
    );
    add(
      "UI11",
      ["DIFF12"],
      "field detail padding",
      ref.description?.css.padding ?? null,
      cand.description?.css.padding ?? null,
    );
  }
  if (reference.response && candidate.response) {
    add(
      "UI12",
      ["DIFF15"],
      "response example seam on toolbar",
      reference.response.pre?.css.borderTopWidth ?? null,
      candidate.response.pre?.css.borderTopWidth ?? null,
    );
  }
  const fits = (_, widths) => widths[1] <= widths[0] + 1;
  const widths = (box) => box && [box.clientWidth, box.scrollWidth];
  const rect = (data, key, index) => data[key]?.rect[index] ?? null;

  add(
    "UI01",
    ids.sign,
    "full-width header",
    rect(ref, "header", 2),
    rect(cand, "header", 2),
    close,
  );
  add("UI01", ids.sign, "brand in header", true, cand.structure.brandInHeader);
  add(
    "UI02",
    ids.sign,
    "header height",
    rect(ref, "header", 3),
    rect(cand, "header", 3),
    close,
  );
  add("UI02", ids.sign, "page palette", ref.background, cand.background);
  if (ref.sidebar)
    add(
      "UI02",
      ["DIFF04"],
      "sidebar width",
      rect(ref, "sidebar", 2),
      rect(cand, "sidebar", 2),
      close,
    );
  if (ref.sidebar) {
    add(
      "UI03",
      ["DIFF03"],
      "search in sidebar",
      true,
      cand.structure.searchInSidebar,
    );
    add(
      "UI03",
      ["DIFF03"],
      "one visible search",
      1,
      cand.structure.visibleSearches,
    );
  }
  add(
    "UI01",
    ["DIFF01"],
    "header outside reader",
    false,
    cand.structure.headerInMain,
  );
  add(
    "UI01",
    ["DIFF01", "DIFF23"],
    "root horizontal width",
    state.width,
    cand.scrollWidth,
    close,
  );
  add(
    "UI18",
    ["DIFF02", "DIFF21"],
    "authorize control",
    Boolean(ref.auth) || null,
    Boolean(cand.auth) || null,
  );
  add(
    "UI08",
    ids.sign,
    "primary button height",
    rect(ref, "primary", 3),
    rect(cand, "primary", 3),
    close,
  );
  for (const name of [
    "backgroundColor",
    "borderRadius",
    "fontWeight",
    "padding",
  ]) {
    add(
      "UI08",
      ["DIFF09", "DIFF23"],
      `primary button ${name}`,
      ref.primary?.css[name] ?? null,
      cand.primary?.css[name] ?? null,
    );
  }
  add(
    "UI09",
    ["DIFF10"],
    "active reader tab count",
    1,
    cand.rail?.active ?? null,
  );
  add(
    "UI09",
    ["DIFF10"],
    "active reader tab border",
    ref.tab?.css.borderBottomWidth ?? null,
    cand.tab?.css.borderBottomWidth ?? null,
  );
  add(
    "UI19",
    ["DIFF10", "DIFF24"],
    "reader tab local width",
    widths(ref.rail),
    widths(cand.rail),
    fits,
  );
  add(
    "UI19",
    ["DIFF10", "DIFF24"],
    "reader tab rows",
    ref.rail?.rows ?? null,
    cand.rail?.rows ?? null,
  );

  if (state.operation === "confirm") {
    add(
      "UI10",
      ids.confirm,
      "field table local width",
      widths(ref.rows),
      widths(cand.rows),
      fits,
    );
    add(
      "UI10",
      ids.confirm,
      "side example visible",
      Boolean(ref.pre) || null,
      Boolean(cand.pre) || null,
    );
  }
  if (reference.example) {
    add(
      "UI12",
      ["DIFF14", "DIFF15"],
      "example first glyph",
      Boolean(reference.example.pre?.firstGlyph) || null,
      Boolean(candidate.example?.pre?.firstGlyph) || null,
    );
  }
  if (state.matched) {
    for (const [index, axis] of ["x", "y"].entries()) {
      add(
        "UI09",
        ["DIFF14", "DIFF15"],
        "matched example first glyph " + axis,
        reference.example?.pre?.firstGlyph?.[index] ?? null,
        candidate.example?.pre?.firstGlyph?.[index] ?? null,
        (expected, actual) => Math.abs(expected - actual) <= 2,
      );
    }
  }
  if (state.name.startsWith("breakpoint-")) {
    if (state.width === 720 || state.width === 981) {
      add(
        "UI02",
        ["DIFF01"],
        "container-dependent reader inset x",
        rect(ref, "path", 0),
        rect(cand, "path", 0),
        close,
      );
      add(
        "UI02",
        ["DIFF01"],
        "container-dependent route width",
        rect(ref, "path", 2),
        rect(cand, "path", 2),
        close,
      );
    }
    if ([1650, 1722].includes(state.width)) {
      add(
        "UI11",
        ["DIFF12", "DIFF23"],
        "wide field description font size",
        ref.description?.css.fontSize ?? null,
        cand.description?.css.fontSize ?? null,
      );
    }
  }
  if (ref.searchShell) {
    add(
      "UI03",
      ["DIFF03"],
      "search shell height",
      rect(ref, "searchShell", 3),
      rect(cand, "searchShell", 3),
      close,
    );
    add(
      "UI03",
      ["DIFF03"],
      "search input height",
      rect(ref, "search", 3),
      rect(cand, "search", 3),
      close,
    );
    add(
      "UI03",
      ["DIFF03"],
      "search shell input and shortcut",
      true,
      Boolean(
        cand.searchShell?.parts?.includes("input") &&
        cand.searchShell?.parts?.includes("kbd"),
      ),
    );
  }
  if (reference.open) {
    const r = reference.open;
    const c = candidate.open;
    const uploadAlignment = {
      state: state.name,
      sameDeclaredContent: Boolean(state.matchedUpload),
      measurements: [],
    };
    for (const key of [
      "title",
      "rail",
      "debugTarget",
      "debugRail",
      "environment",
      "mediaLabel",
      "sceneInput",
      "file",
      "send",
      "debugFoot",
    ]) {
      const expected = rect(reference.selected, key, 1);
      const actual = rect(candidate.selected, key, 1);
      if (expected == null || actual == null) continue;
      const delta = Math.round((actual - expected) * 10) / 10;
      uploadAlignment.measurements.push({
        node: key,
        expected,
        actual,
        delta,
        within2px: Math.abs(delta) <= 2,
      });
    }
    report.uploadAnchorComparisons.push(uploadAlignment);
    if (state.width < 981 && mode === "candidate") {
      const address = candidate.selected.uploadFlow.address;
      const lines = address?.lines || [];
      add(
        "UI16",
        ["DIFF19"],
        "URL wraps at separators and copies in full",
        true,
        candidate.copiedAddressMatches &&
          lines.length > 0 &&
          lines.join("") === address.text &&
          lines.every(
            (line, i) =>
              line.length > 1 &&
              (!i || /^[/?&#]/u.test(line) || /[/?&#]$/u.test(lines[i - 1])),
          ),
      );
    }
    add(
      "UI15",
      ids.upload,
      "open console width",
      rect(r, "debug", 2),
      rect(c, "debug", 2),
      close,
    );
    add(
      "UI16",
      ids.upload,
      "console tab local width",
      widths(r.debugRail),
      widths(c.debugRail),
      fits,
    );
    add(
      "UI16",
      ids.upload,
      "send button height",
      rect(r, "send", 3),
      rect(c, "send", 3),
      close,
    );
    // The approved native button takes part of the vertical padding. Keep
    // comparing the outer height, color, radius and inline insets to V1.9.
    for (const property of [
      "borderRadius",
      "paddingInlineStart",
      "paddingInlineEnd",
      "backgroundColor",
    ]) {
      add(
        "UI17",
        ["DIFF20"],
        "file input " + property,
        r.file?.css[property] ?? null,
        c.file?.css[property] ?? null,
      );
    }
    if (state.width < 981) {
      add(
        "UI16",
        ["DIFF19"],
        "console tabs use the reference row count",
        r.debugRail?.rows ?? null,
        c.debugRail?.rows ?? null,
      );
    }
    add(
      "UI16",
      ["DIFF19"],
      "send aligns right in the dock",
      true,
      c.send && c.debugFoot
        ? c.debugFoot.rect[0] +
            c.debugFoot.rect[2] -
            (c.send.rect[0] + c.send.rect[2]) <=
            18
        : null,
    );
    if (state.width >= 1280) {
      for (const property of ["fontSize", "lineHeight"]) {
        add(
          "UI15",
          ["DIFF01", "DIFF18"],
          "docked reader title " + property,
          r.title?.css[property] ?? null,
          c.title?.css[property] ?? null,
        );
      }
      add(
        "UI15",
        ["DIFF01", "DIFF18"],
        "docked route x",
        rect(r, "path", 0),
        rect(c, "path", 0),
        close,
      );
      add(
        "UI15",
        ["DIFF01", "DIFF18"],
        "docked route width",
        rect(r, "path", 2),
        rect(c, "path", 2),
        close,
      );
      add(
        "UI16",
        ["DIFF18"],
        "independent dock body scrolling",
        "auto",
        c.debugBody?.css.overflowY ?? null,
      );
      add(
        "UI16",
        ["DIFF18"],
        "dock close width",
        rect(r, "closeDebug", 2),
        rect(c, "closeDebug", 2),
        close,
      );
      add(
        "UI16",
        ["DIFF18"],
        "dock close height",
        rect(r, "closeDebug", 3),
        rect(c, "closeDebug", 3),
        close,
      );
      add(
        "UI16",
        ["DIFF19"],
        "dock send stays at viewport bottom",
        state.height - (r.send.rect[1] + r.send.rect[3]),
        state.height - (c.send.rect[1] + c.send.rect[3]),
        close,
      );
    } else {
      add(
        "UI16",
        ["DIFF18"],
        "inline return remains on the right",
        true,
        c.closeDebug && c.debug
          ? c.closeDebug.rect[0] > c.debug.rect[0] + c.debug.rect[2] / 2
          : null,
      );
      add(
        "UI16",
        ["DIFF18"],
        "inline reader active border fades",
        r.tab?.css.color ?? null,
        c.tab?.css.color ?? null,
      );
    }
    if (state.lang === "zh-CN") {
      add(
        "UI17",
        ["DIFF20", "DIFF24"],
        "Chinese file label",
        Boolean(r.file?.label) || null,
        c.file?.label?.split("\n")[0] ?? null,
        (_, label) => !/\(required\)/iu.test(label) && /\*|必填/u.test(label),
      );
    }
    add(
      "UI17",
      ["DIFF20"],
      "selected file count",
      reference.selected.file?.selected ?? null,
      candidate.selected.file?.selected ?? null,
    );
    add(
      "UI17",
      ["DIFF20"],
      "native file field height",
      rect(reference.selected, "file", 3),
      rect(candidate.selected, "file", 3),
      close,
    );
    if (mode === "candidate") {
      const file = candidate.selected.file;
      const button = file?.nativeButton;
      add(
        "UI17",
        ["DIFF20"],
        "approved native button theme and rounded border",
        true,
        Boolean(
          button &&
          button.borderWidth === "1px" &&
          button.borderStyle === "solid" &&
          button.radius === "6px" &&
          button.lineHeight === file.css.lineHeight &&
          button.text === button.themeText &&
          button.background === button.themeBackground &&
          button.border === button.themeBorder &&
          button.text !== button.background &&
          button.border !== "rgba(0, 0, 0, 0)",
        ),
      );
      add(
        "UI17",
        ["DIFF20"],
        "native field stays within console and its height is stable",
        true,
        Boolean(
          file &&
          file.rect[0] >= c.debug.rect[0] &&
          file.rect[0] + file.rect[2] <=
            c.debug.rect[0] + c.debug.rect[2] + 1 &&
          file.scrollWidth <= file.clientWidth + 1 &&
          Math.abs(rect(c, "file", 3) - file.rect[3]) <= 1,
        ),
      );
    }
    if (candidate.reopened) {
      add(
        "UI17",
        ["DIFF20"],
        "mobile reopen preserves input and selection",
        true,
        candidate.reopened.sameInput && candidate.reopened.file.selected === 1,
      );
      add(
        "UI16",
        ["DIFF18"],
        "initial and reopened editor share anchor",
        true,
        Math.abs(
          candidate.reopened.structure.scrollTop -
            candidate.selected.structure.scrollTop,
        ) <= 2,
      );
      add(
        "UI16",
        ["DIFF18"],
        "selecting a file does not move Send",
        rect(candidate.open, "send", 1),
        rect(candidate.selected, "send", 1),
        close,
      );
      add(
        "UI16",
        ["DIFF19"],
        "narrow request server summary exists",
        true,
        Boolean(c.environment),
      );
      add(
        "UI17",
        ["DIFF20"],
        "narrow single media badge exists",
        true,
        Boolean(c.mediaLabel),
      );
    }
    if (state.matchedUpload) {
      const nearAnchor = (expected, actual) =>
        Number.isFinite(expected) &&
        Number.isFinite(actual) &&
        Math.abs(expected - actual) <= 2;
      const rf = reference.selected;
      const cf = candidate.selected;
      for (const key of ["title", "description"]) {
        add(
          "UI17",
          ["DIFF18"],
          "same declared upload " + key,
          rf.uploadFlow[key]?.text ?? null,
          cf.uploadFlow[key]?.text ?? null,
        );
      }
      for (const key of ["title", "file", "send"]) {
        add(
          "UI17",
          ["DIFF18", "DIFF19", "DIFF20"],
          "same upload content " + key + " y",
          rect(rf, key, 1),
          rect(cf, key, 1),
          nearAnchor,
        );
      }
      add(
        "UI17",
        ["DIFF20"],
        "same upload content scene field height",
        rect(rf, "sceneInput", 3),
        rect(cf, "sceneInput", 3),
        close,
      );
      add(
        "UI17",
        ["DIFF20"],
        "same upload content field-to-field gap",
        rect(rf, "file", 1) -
          rect(rf, "sceneInput", 1) -
          rect(rf, "sceneInput", 3),
        rect(cf, "file", 1) -
          rect(cf, "sceneInput", 1) -
          rect(cf, "sceneInput", 3),
        nearAnchor,
      );
    }
    if (candidate.longInline) {
      add(
        "UI16",
        ["DIFF18"],
        "last long inline field remains visible above the footer",
        true,
        candidate.longInline.scrollTop > 0 &&
          candidate.longInline.focus &&
          candidate.longInline.fieldBottom <= candidate.longInline.footerTop,
      );
    }
    if (candidate.fileResize) {
      add(
        "UI17",
        ["DIFF18", "DIFF20"],
        "unchanged input node after resize",
        true,
        candidate.fileResize.same,
      );
      add(
        "UI17",
        ["DIFF18", "DIFF20"],
        "unchanged selection after resize",
        1,
        candidate.fileResize.selected,
      );
      add(
        "UI15",
        ["DIFF18"],
        "resized console width",
        reference.fileResize.debug?.rect[2] ?? null,
        candidate.fileResize.debug?.rect[2] ?? null,
        close,
      );
    }
  }
  if (reference.navigation && candidate.navigation) {
    const expected = reference.navigation;
    const actual = candidate.navigation;
    add(
      "UI03",
      ["DIFF03"],
      "all categories wording",
      expected.all.scope,
      actual.all.scope,
    );
    add(
      "UI03",
      ["DIFF03"],
      "reset wording",
      expected.all.reset,
      actual.all.reset,
    );
    for (const prop of ["marginTop", "marginBottom", "gap", "alignItems"]) {
      add(
        "UI03",
        ["DIFF03"],
        "scope row " + prop,
        expected.all.dimensions.navScopeRow?.css[prop] ?? null,
        actual.all.dimensions.navScopeRow?.css[prop] ?? null,
      );
    }
    for (const key of ["navScope", "navReset"]) {
      add(
        "UI03",
        ["DIFF03"],
        "scope control height " + key,
        rect(expected.all.dimensions, key, 3),
        rect(actual.all.dimensions, key, 3),
        close,
      );
    }
    const box = actual.all.dimensions;
    add(
      "UI03",
      ["DIFF03"],
      "reset is at the scope row trailing edge",
      true,
      Boolean(
        box.navReset &&
        box.navScopeRow &&
        Math.abs(
          box.navScopeRow.rect[0] +
            box.navScopeRow.rect[2] -
            box.navReset.rect[0] -
            box.navReset.rect[2],
        ) < 2,
      ),
    );
    add(
      "UI03",
      ["DIFF03"],
      "scope alone filters entries",
      true,
      actual.scoped.keyword === "" &&
        actual.scoped.count > 0 &&
        actual.scoped.count < actual.all.count,
    );
    add(
      "UI03",
      ["DIFF03"],
      "search hits without duplicate clear controls",
      true,
      actual.found.count > 0 && actual.found.clear === 0,
    );
    add(
      "UI03",
      ["DIFF03"],
      "empty search has a single clear",
      true,
      actual.empty.count === 0 && actual.empty.clear === 1,
    );
    add(
      "UI03",
      ["DIFF03"],
      "clear restores entries and search focus",
      true,
      actual.restored.count === actual.all.count &&
        actual.restored.keyword === "" &&
        actual.restored.focus,
    );
    add(
      "UI05",
      ["DIFF04"],
      "collapse and expand update the visible directory",
      true,
      actual.folded === 0 && actual.reopened > 0,
    );
    if (expected.narrow && actual.narrow) {
      add(
        "UI06",
        ["DIFF04"],
        "minimum sidebar width",
        rect(expected.narrow, "sidebar", 2),
        rect(actual.narrow, "sidebar", 2),
        close,
      );
      add(
        "UI03",
        ["DIFF03"],
        "minimum sidebar scope fits",
        true,
        actual.narrow.navScopeRow.scrollWidth <=
          actual.narrow.navScopeRow.clientWidth + 1,
      );
    }
  }
  if (reference.overview) {
    add(
      "UI05",
      ["DIFF06"],
      "overview grid column count",
      reference.overview,
      candidate.overview ?? null,
    );
    add(
      "UI20",
      ["DIFF24"],
      "directory keyboard focus rings",
      true,
      Boolean(
        candidate.focus?.length &&
        candidate.focus.every(
          ([hasFocus, width, offset]) =>
            hasFocus && width === "2px" && offset === "2px",
        ),
      ),
    );
  }
  if (state.longForm && candidate.scrolled) {
    add(
      "UI16",
      ["DIFF18"],
      "long dock scrolls in its body",
      true,
      candidate.longDock,
    );
    for (const key of ["debugHead", "debugFoot"]) {
      add(
        "UI16",
        ["DIFF18"],
        "long dock keeps " + key + " fixed",
        rect(candidate.open, key, 1),
        rect(candidate.scrolled, key, 1),
        close,
      );
    }
  }
  add(
    "UI21",
    ["DIFF17"],
    "visual actions do not send",
    0,
    candidate.transport.writes + candidate.transport.unexpected.length,
  );
}

async function main() {
  assert.ok(
    [
      "candidate",
      "reference",
      "missing-control",
      "missing-auth-fixture",
    ].includes(mode),
    "Unknown visual control",
  );
  const reference = await readApproved(
    values.reference,
    referenceIdentity,
    "V1.9 HTML",
  );
  await readApproved(
    values.requirements,
    requirementsIdentity,
    "V1.9 requirements",
  );
  report.reference = {
    html: sha256(reference),
    requirements: requirementsIdentity[1],
  };
  const dist = resolve(
    values.dist ?? new URL("../dist/", import.meta.url).pathname,
  );
  const module = (name) =>
    import(pathToFileURL(resolve(dist, "lib/docs", name)).href);
  const [
    { normalizeDocsConfig },
    { renderVextDocsHTML },
    { VEXT_DOCS_APP_JS: js, VEXT_DOCS_STYLE_CSS: css },
  ] = await Promise.all([
    module("normalize-config.js"),
    module("renderers/vext-html.js"),
    module("renderers/vext-assets.js"),
  ]);
  const config = normalizeDocsConfig();
  const shell = renderVextDocsHTML({
    ...config,
    project: { name: "vext-visual-fixture", scripts: [] },
  });
  report.assets = { js: sha256(js), css: sha256(css), shell: sha256(shell) };
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
    ...(values["font-config"]
      ? { env: { ...process.env, FONTCONFIG_FILE: values["font-config"] } }
      : {}),
  });
  report.chromium = browser.version();
  report.fontConfig = values["font-config"]
    ? sha256(await readFile(values["font-config"]))
    : null;
  try {
    const assets = {
      config: {
        ui: config.ui,
        endpoints: config.publicEndpoints,
        tryItOut: config.tryItOut,
        sources: [],
      },
      css,
      js,
      shell,
    };
    for (const state of [
      ...states,
      scrollState,
      inlineScrollState,
      ...matchedStates,
      ...matchedUploadStates,
      ...breakpointStates,
    ].filter((state) => !focus || focus.includes(state.operation))) {
      try {
        const ref = await capture(browser, state, "ref", reference, assets);
        const cand = await capture(
          browser,
          state,
          mode === "candidate" ? "candidate" : "ref",
          reference,
          assets,
          mode === "missing-control" && state.name === "desktop-dark",
        );
        report.states[state.name] = {
          configuration: state,
          reference: ref,
          actual: cand,
        };
        if (ref.transport.writes || ref.transport.unexpected.length) {
          throw new Error(
            "Reference issued an unexpected request or browser event",
          );
        }
        compare(state, ref, cand);
      } catch (error) {
        report.errors.push({
          state: state.name,
          message: error.message.split("\n")[0],
        });
      }
    }
    if (
      (!focus || focus.includes("auth")) &&
      ["candidate", "missing-auth-fixture"].includes(mode)
    ) {
      for (const [name, width, height, lang, theme, threeSchemes] of [
        ["desktop-light-en", 1440, 900, "en", "light"],
        ["mobile-dark-zh", 390, 844, "zh-CN", "dark"],
        ["mobile-light-en", 390, 844, "en", "light"],
        ["mobile-narrow-multiple-zh", 335, 844, "zh-CN", "dark", true],
        ["mobile-narrow-multiple-en", 335, 844, "en", "light", true],
      ]) {
        if (mode === "missing-auth-fixture" && !threeSchemes) continue;
        const state = {
          name,
          width,
          height,
          lang,
          theme,
          operation: "auth",
          expectedSchemes: threeSchemes
            ? expectedAuthSchemes
            : { bearerAuth: expectedAuthSchemes.bearerAuth },
          multipleAuth: threeSchemes && mode !== "missing-auth-fixture",
        };
        try {
          report.states[name] = {
            configuration: state,
            actual: await capture(
              browser,
              state,
              "candidate",
              reference,
              assets,
            ),
          };
        } catch (error) {
          report.errors.push({
            state: name,
            message: error.message.split("\n")[0],
          });
        }
      }
    }
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (error) {
  report.errors.push({ message: error.message });
}
const failed = report.checks.filter(({ status }) => status !== "pass");
report.status = report.errors.length
  ? "error"
  : failed.length
    ? "fail"
    : "pass";
if (values.output)
  await writeFile(values.output, JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify({
    mode,
    status: report.status,
    checks: report.checks.length,
    failures: failed.map(({ state, ui, name, status }) => ({
      state,
      ui,
      name,
      status,
    })),
    errors: report.errors,
  }),
);
process.exitCode = report.errors.length ? 2 : failed.length ? 1 : 0;
