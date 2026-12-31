import assert from "node:assert/strict";
import { createServer } from "node:http";

export async function writeDocsExamplesFixture(write) {
  await write(
    "src/routes/example-catalog.mjs",
    `
    import { defineRoutes } from "vextjs";
    export default defineRoutes(app => {
      const received = [];
      const echo = async (req, res) => {
        received.push({ url: req.url, authorization: req.headers.authorization || "", body: req.body || null,
          first: req.headers["x-fixture"] || "", second: req.headers["x-second"] || "" });
        res.setHeader("Content-Type", "application/json");
        res.text('{"wide":9007199254740993,"marker":"wire"}');
      };
      app.get("/received", {docs:{hidden:true}}, async (_, res) => res.json(received));
      app.get("/field-paths", {
        docs: { responses: { 200: {
          schema: {items:{type:"array",items:{type:"object",properties:{
            "a.b":{type:"string",nullable:true},a:{type:"object",properties:{b:{type:"string"}}},
          },required:["a.b"]}}},
          example: {items:[{"a.b":"literal",a:{b:"nested"}}]},
        }}}
      }, echo);
      app.get("/lookup", {
        validate: { query: { category:"string!", region:"string?", search:"string?" } },
        docs: { request: { examples: {
          local: { summary:"Local entries", value:{ query:{category:"city",region:"CN"} } },
          all: { summary:"All entries", value:{ query:{category:"country"} } }
        }}, responses:{200:{example:{source:"contract"}}} }
      }, echo);
      app.post("/write", {
        validate: { body: { count:"number!", active:"boolean!", label:"string?" } },
        docs: { request: { body: { examples:{
          first:{ summary:"Zero and false", value:{count:0,active:false,label:"  0012  "} },
          second:{ summary:"Second value", value:{count:1,active:true} }
        }}}}
      }, echo);
    });
  `,
  );
}

export async function probeDocsExamples(browser, base) {
  const context = await browser.newContext({
    locale: "zh-CN",
    viewport: { width: 1722, height: 893 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  const dialogs = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  await page.addInitScript(() => {
    window.docsExampleHookCount = 0;
    window.VextDocsHooks = {
      beforeRequest() {
        window.docsExampleHookCount += 1;
      },
      afterResponse({ response }) {
        return {
          response: { body: response.body.replace("wire", "after-hook") },
        };
      },
    };
  });
  const recorded = async () =>
    (await (await page.request.get(base + "/example-catalog/received")).json())
      .data;
  const open = async (method, route) => {
    const name = method + " /example-catalog/" + route;
    await page.getByRole("button", { name, exact: true }).click();
    const operation = page.locator("article.vext-docs-operation");
    await operation
      .getByText("/example-catalog/" + route, { exact: true })
      .waitFor();
    return operation;
  };
  try {
    await page.goto(base + "/docs");
    await page
      .locator(".vext-docs-overview-grid")
      .getByRole("button", { name: /^HTTP API \d+$/ })
      .waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    const currentUrl = page.url();
    const openSpec = page.getByRole("link", { name: "OpenAPI", exact: true });
    await openSpec.click();
    const spec = page.locator("#vext-docs-spec-preview");
    assert.equal(page.url(), currentUrl);
    assert.equal(await openSpec.getAttribute("aria-expanded"), "true");
    await spec
      .getByRole("button", { name: "Copy OpenAPI", exact: true })
      .click();
    await spec.getByRole("button", { name: "Copied", exact: true }).waitFor();
    const copiedSpec = JSON.parse(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    assert.ok(Object.hasOwn(copiedSpec.paths, "/example-catalog/lookup"));
    assert.ok(!Object.hasOwn(copiedSpec.paths, "/example-catalog/received"));
    await spec
      .getByRole("button", { name: "Close OpenAPI", exact: true })
      .press("Escape");
    assert.equal(await openSpec.getAttribute("aria-expanded"), "false");
    assert.equal(
      await openSpec.evaluate((element) => element === document.activeElement),
      true,
    );
    await page.evaluate(() => {
      location.hash =
        "vext-docs-operation-get-example-catalog-lookup-response-422";
    });
    await page
      .locator("#vext-docs-operation-get-example-catalog-lookup")
      .getByRole("tab", { name: "422", exact: true, selected: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", {
          name: "GET /example-catalog/lookup",
          exact: true,
        })
        .getAttribute("aria-current"),
      "location",
    );
    const lookup = await open("GET", "lookup");
    const metadata = lookup
      .locator("summary")
      .filter({ hasText: /^Metadata$/ });
    await metadata.click();
    assert.equal(
      await metadata.evaluate((element) => element.parentElement.open),
      true,
    );
    await metadata.press("Escape");
    assert.equal(
      await metadata.evaluate((element) => element.parentElement.open),
      false,
    );
    const lookupExamples = lookup.locator(".vext-docs-reader");
    await lookupExamples
      .getByRole("tab", { name: "Request examples", exact: true })
      .click();
    await lookupExamples
      .getByRole("button", { name: "Local entries", exact: true })
      .click();
    await lookupExamples
      .getByRole("button", { name: "Copy example", exact: true })
      .click();
    await lookupExamples
      .getByRole("button", { name: "Copied", exact: true })
      .waitFor();
    assert.deepEqual(
      JSON.parse(await page.evaluate(() => navigator.clipboard.readText())),
      { query: { category: "city", region: "CN" } },
    );
    assert.deepEqual(await recorded(), []);
    assert.equal(await page.evaluate(() => window.docsExampleHookCount), 0);

    await lookupExamples
      .getByRole("button", { name: "Send example request", exact: true })
      .click();
    await lookupExamples
      .getByRole("button", { name: "Response preview", exact: true })
      .first()
      .waitFor();
    await lookupExamples
      .getByRole("button", { name: "All entries", exact: true })
      .click();
    await lookupExamples
      .getByRole("button", { name: "Send example request", exact: true })
      .click();
    await lookupExamples
      .getByRole("button", { name: "Response preview", exact: true })
      .first()
      .waitFor();
    const first = await recorded();
    assert.deepEqual(
      first.map(({ url }) =>
        Object.fromEntries(new URL(url, base).searchParams),
      ),
      [{ category: "city", region: "CN" }, { category: "country" }],
    );
    await lookupExamples.getByRole("button", { name: "Local entries" }).click();
    const inline = lookupExamples.locator("[data-example-result]");
    await inline.getByRole("button", { name: "Request" }).click();
    assert.match(await inline.innerText(), /All entries/);
    assert.match(await inline.innerText(), /category=country/);
    assert.doesNotMatch(await inline.innerText(), /region=CN/);
    await inline.getByRole("button", { name: "Response preview" }).click();
    assert.match(await inline.innerText(), /9007199254740993/);
    await inline.getByRole("button", { name: "Request" }).click();
    assert.match(await inline.innerText(), /category=country/);
    await lookupExamples
      .getByRole("button", { name: "Open result in console", exact: true })
      .click();
    const result = page.locator(".vext-docs-tryout[open]");
    await result
      .getByRole("button", { name: "Copy body", exact: true })
      .click();
    await result.getByRole("button", { name: "Copied", exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      '{"wide":9007199254740993,"marker":"after-hook"}',
    );
    assert.equal((await recorded()).length, 2);

    const write = await open("POST", "write");
    const reader = write.locator(".vext-docs-reader");
    await reader
      .getByRole("tab", { name: "Request examples", exact: true })
      .click();
    await reader
      .getByRole("button", { name: "Second value", exact: true })
      .click();
    await reader
      .getByRole("button", { name: "Send example request", exact: true })
      .click();
    await reader.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal((await recorded()).length, 2);
    await reader
      .getByRole("button", { name: "Zero and false", exact: true })
      .click();
    await reader
      .getByRole("button", { name: "Send example request", exact: true })
      .click();
    await reader
      .getByRole("button", { name: "Confirm send POST", exact: true })
      .click();
    await reader
      .getByRole("button", { name: "Response preview", exact: true })
      .waitFor();
    const final = await recorded();
    assert.equal(final.length, 3);
    assert.deepEqual(final[2].body, {
      count: 0,
      active: false,
      label: "  0012  ",
    });
    assert.equal(await page.evaluate(() => window.docsExampleHookCount), 4);

    await reader
      .getByRole("button", { name: "Use in console", exact: true })
      .click();
    const body = page.locator(".vext-docs-tryout[open]").getByRole("textbox", {
      name: "Request body",
      exact: true,
    });
    assert.deepEqual(JSON.parse(await body.inputValue()), final[2].body);
    await body.fill('{"count":3,"active":false,"label":"中文草稿"}');
    await page.locator("#vext-docs-search").fill("unmatched filter");
    await page
      .getByRole("button", { name: "Switch to Chinese", exact: true })
      .click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
    assert.equal(
      await write
        .getByRole("textbox", { name: "请求体", exact: true })
        .inputValue(),
      '{"count":3,"active":false,"label":"中文草稿"}',
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    assert.equal((await recorded()).length, 3);
    await page.setViewportSize({ width: 1722, height: 893 });
    await page.getByRole("button", { name: "切换到英文", exact: true }).click();
    await page.locator("#vext-docs-search").fill("");
    const paths = await open("GET", "field-paths");
    await paths.getByRole("tab", { name: "Responses", exact: true }).click();
    const fieldRow = (name) =>
      paths.locator(".vext-docs-field-table tbody tr").filter({
        has: page.getByText(name, { exact: true }),
      });
    for (const branch of ["items", "a"]) {
      await fieldRow(branch)
        .getByRole("button", { name: "Toggle fields", exact: true })
        .click();
    }
    for (const [name, expected] of [
      ["b", "data.items[].a.b"],
      ["a.b", 'data.items[]["a.b"]'],
    ]) {
      const row = fieldRow(name);
      await row.getByRole("button", { name: "Copy path", exact: true }).click();
      await row.getByRole("button", { name: "Copied", exact: true }).waitFor();
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        expected,
      );
    }
    assert.match(await fieldRow("a.b").innerText(), /nullable/u);
    assert.equal(
      await fieldRow("a.b").locator(".vext-docs-required-marker").count(),
      1,
    );
    const fieldFilter = paths.getByRole("searchbox", {
      name: "Filter fields",
      exact: true,
    });
    await fieldFilter.fill('data.items[]["a.b"]');
    assert.equal(await fieldRow("a.b").count(), 1);
    assert.equal(await fieldRow("b").count(), 0);
    await fieldFilter.fill("");
    assert.equal(await fieldRow("b").count(), 1);
    assert.equal((await recorded()).length, 3);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, []);
    return {
      case: "Docs example groups, cancellation, body fidelity, Hooks, clipboard, draft and language",
      status: "PASS",
      received: final.map(({ url, body }) => ({ url, body })),
      beforeRequestCalls: 4,
    };
  } finally {
    await context.close();
  }
}

export async function probeDocsAuthSlots(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1722, height: 893 },
  });
  const page = await context.newPage();
  const path = "/example-catalog/lookup";
  const recorded = async () =>
    (await (await page.request.get(base + "/example-catalog/received")).json())
      .data;
  const count = (await recorded()).length;
  const header = (name) => ({ type: "apiKey", in: "header", name });
  const query = (name) => ({ type: "apiKey", in: "query", name });
  const both = [{ a: [], b: [] }];
  const fixtures = [
    {
      schemes: [header("X-Fixture"), header("x-fixture")],
      issue: /Authorization conflict.*header.*x-fixture/,
    },
    {
      schemes: [header("X-Fixture"), header("x-fixture")],
      complete: true,
      issue: /Authorization conflict.*header.*x-fixture/,
    },
    {
      schemes: [query("fixture"), query("fixture")],
      issue: /Authorization conflict.*query.*fixture/,
    },
    {
      schemes: [{ type: "http", scheme: "bearer" }, header("Authorization")],
      issue: /Authorization conflict.*authorization/,
    },
    {
      schemes: [header("X-Fixture"), header("X-Second")],
      issue: /Missing or unsupported authorization: b/,
    },
    { schemes: [header("X-Fixture"), header("X-Second")], complete: true },
    {
      schemes: [header("X-Fixture"), header("X-Second")],
      complete: true,
      alternatives: true,
    },
  ];
  let fixture;
  await page.route(/\/_vext\/docs\/openapi\.json(?:\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const document = await response.json();
    const [a, b] = fixture.schemes;
    document.components = { ...document.components, securitySchemes: { a, b } };
    document.security = fixture.alternatives ? [{ a: [] }, { b: [] }] : both;
    delete document.paths[path].get.security;
    await route.fulfill({ response, json: document });
  });
  const checked = [];
  try {
    for (fixture of fixtures) {
      const originalLength = (await recorded()).length;
      await page.goto(base + "/docs");
      await page
        .getByRole("button", { name: "GET " + path, exact: true })
        .click();
      const operation = page.locator("article.vext-docs-operation");
      const reader = operation.locator(".vext-docs-reader");
      await page.evaluate(({ schemes, complete, alternatives }) => {
        window.fixtureHookCalls = 0;
        window.VextDocsHooks = {
          beforeRequest({ request }) {
            window.fixtureHookCalls++;
            const headers = {};
            const url = new URL(request.target, location.href);
            for (const [index, scheme] of schemes.entries()) {
              if (index === 1 && (!complete || alternatives)) continue;
              const value = "fixture-slot-" + index;
              if (scheme.in === "query")
                url.searchParams.set(scheme.name, value);
              else if (scheme.type === "http")
                headers.authorization = "Bearer " + value;
              else headers[scheme.name] = value;
            }
            return { target: url.href, headers };
          },
        };
      }, fixture);
      if (fixture.alternatives) {
        await operation
          .getByRole("button", { name: "Try it out", exact: true })
          .click();
        const console = page.locator(".vext-docs-tryout[open]");
        await console
          .getByRole("tab", { name: "Headers", exact: true })
          .click();
        await console
          .getByRole("combobox", { name: "Authorization option" })
          .selectOption("0");
      }
      await reader
        .getByRole("tab", { name: "Request examples", exact: true })
        .click();
      await reader
        .getByRole("button", { name: "Send example request", exact: true })
        .click();
      if (fixture.issue) {
        await reader
          .locator("[data-example-feedback]")
          .filter({ hasText: fixture.issue })
          .waitFor();
        assert.equal((await recorded()).length, originalLength);
      } else {
        await reader
          .getByRole("button", { name: "Response preview" })
          .waitFor();
        const records = await recorded();
        assert.equal(records.length, originalLength + 1);
        assert.equal(records.at(-1).first, "fixture-slot-0");
        assert.equal(
          records.at(-1).second,
          fixture.alternatives ? "" : "fixture-slot-1",
        );
      }
      assert.equal(await page.evaluate(() => window.fixtureHookCalls), 1);
      checked.push({
        expected: fixture.issue?.source ?? "accepted",
        received: (await recorded()).length - originalLength,
        hookCalls: 1,
      });
    }
    assert.equal((await recorded()).length, count + 2);
    return {
      case: "Docs auth physical slots, inherited alternatives and final Hook values",
      status: "PASS",
      checked,
    };
  } finally {
    await context.close();
  }
}

export async function probeDocsRawAuthorization(
  browser,
  base,
  actions = ["single", "bulk", "bulk-multiple", "target"],
) {
  const path = "/example-catalog/lookup";
  const names = ["x-fixture", "x-second", "authorization"];
  const received = [];
  const startReceiver = async () => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, base);
      res.setHeader("Access-Control-Allow-Origin", base);
      res.setHeader(
        "Access-Control-Allow-Headers",
        names.join(",") + ", x-trace",
      );
      if (req.method === "OPTIONS") return res.writeHead(204).end();
      if (req.method !== "GET" || url.pathname !== path) {
        return res.writeHead(404).end();
      }
      received.push({
        target: server.address().port,
        sensitive: names.filter((name) => Object.hasOwn(req.headers, name)),
        trace: req.headers["x-trace"] === "keep-trace",
        topics: url.searchParams.getAll("topic"),
      });
      res.setHeader("Content-Type", "application/json");
      res.end('{"confirmed":true}');
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    return server;
  };
  const first = await startReceiver();
  let second;
  try {
    second = await startReceiver();
    const url = (server) => "http://127.0.0.1:" + server.address().port;
    const observations = [];
    for (const action of actions) {
      const context = await browser.newContext({
        viewport: { width: 1722, height: 893 },
        permissions: ["clipboard-read", "clipboard-write"],
      });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const button = (host, name) =>
        host.getByRole("button", { name, exact: true });
      const tab = (host, name) =>
        host.getByRole("tab", {
          name: ["Params", "Headers"].includes(name)
            ? new RegExp("^" + name + "(?: \\(\\d+\\))?$")
            : name,
          exact: true,
        });
      const multiple = action === "single" || action === "bulk-multiple";
      const sampleValue = "synthetic-header-a";
      const headers = {
        "x-FiXtUrE": sampleValue,
        "X-Trace": "keep-trace",
        ...(multiple
          ? {
              "X-sEcOnD": "synthetic-header-b",
              Authorization: "Bearer synthetic-header-c",
            }
          : {}),
      };
      const noSecret = (value) => {
        assert.equal(
          /synthetic-header-[abc]/u.test(value),
          false,
          action + " leaked a fixture value",
        );
      };
      const offset = received.length;
      try {
        await context.route("**/*", (route) => {
          const origin = new URL(route.request().url()).origin;
          return [base, url(first), url(second)].includes(origin)
            ? route.continue()
            : route.abort();
        });
        await page.route(
          /\/_vext\/docs\/openapi\.json(?:\?.*)?$/,
          async (route) => {
            const response = await route.fetch();
            const document = await response.json();
            document.components.securitySchemes = {
              sample: { type: "apiKey", in: "header", name: "X-Fixture" },
              secondary: { type: "apiKey", in: "header", name: "X-Second" },
              bearer: { type: "http", scheme: "bearer" },
            };
            document.paths[path].get.security = [
              {},
              { sample: [], secondary: [], bearer: [] },
            ];
            await route.fulfill({ response, json: document });
          },
        );
        await page.goto(
          base + "/docs#vext-docs-operation-get-example-catalog-lookup",
        );
        const article = page.locator(
          "#vext-docs-operation-get-example-catalog-lookup",
        );
        await button(article, "Try it out").click();
        const panel = page.locator(".vext-docs-tryout[open]");
        const aim = async (server) => {
          await button(panel, "Request server").click();
          const settings = page.locator("#vext-docs-server-settings");
          await settings
            .getByRole("combobox", { name: "Server", exact: true })
            .selectOption({ label: "Custom server..." });
          await settings
            .getByRole("textbox", { name: "Base URL", exact: true })
            .fill(url(server));
          await settings.getByText("Done", { exact: true }).click();
        };
        await aim(first);
        await tab(panel, "Params").click();
        await panel
          .getByRole("textbox", { name: "category", exact: true })
          .fill("country");
        await panel.getByText("Raw query fallback", { exact: true }).click();
        await panel.locator("textarea:visible").fill("topic=one&topic=two");
        await tab(panel, "Headers").click();
        await panel
          .getByText("Raw headers JSON fallback", { exact: true })
          .click();
        const raw = panel.locator("textarea:visible");
        await raw.fill(JSON.stringify(headers));
        const effectiveHeaders = panel.locator(".vext-docs-effective-headers");
        const preview = await effectiveHeaders.textContent();
        noSecret(preview);
        assert.match(preview, /^x-fixture: \*\*\*/imu);
        const checkPreview = async () => {
          await tab(panel, "Samples").click();
          const sample = panel.locator(".vext-docs-code-sample pre:visible");
          await tab(panel, "cURL").click();
          const value = await sample.textContent();
          noSecret(value);
          assert.match(value, /keep-trace/u);
          await button(panel, "Copy cURL").click();
          await button(panel, "Copied").waitFor();
          const clipboard = await page.evaluate(() =>
            navigator.clipboard.readText(),
          );
          noSecret(clipboard);
          assert.equal(clipboard, value);
          await tab(panel, "Headers").click();
          return value;
        };
        assert.match(await checkPreview(), /\*\*\*/u);
        const expectedHeaders =
          action === "single" ? ["x-second", "authorization"] : [];
        if (action === "target") {
          await tab(article, "Request examples").click();
          await button(article, "All entries").click();
          await button(article, "Send example request").click();
          const confirmation = article.locator(
            ".vext-docs-example-confirm:visible",
          );
          await confirmation.waitFor();
          assert.ok(
            (await confirmation.locator("code").textContent()).includes(
              url(first),
            ),
          );
          await aim(second);
          await confirmation.waitFor({ state: "hidden" });
          await tab(panel, "Headers").click();
        } else {
          await button(page, "Authorize").click();
          const auth = page.locator("#vext-docs-auth");
          const control =
            action === "single"
              ? button(
                  auth.locator(".vext-docs-credential").filter({
                    has: page.locator('input[aria-label="sample"]'),
                  }),
                  "Clear",
                )
              : button(auth, "Clear credentials");
          // The password inputs are intentionally empty. Raw-only headers must enable clearing.
          assert.equal(
            await control.isEnabled(),
            true,
            action + " clear must be available for a Raw-only credential",
          );
          await control.click();
          await auth.getByText("Done", { exact: true }).click();
        }
        const remaining = JSON.parse(await raw.inputValue());
        const keys = Object.keys(remaining)
          .map((name) => name.toLowerCase())
          .sort();
        assert.deepEqual(
          keys,
          ["x-trace", ...expectedHeaders].sort(),
          action + " left a stale header in Raw",
        );
        assert.equal(
          received.length,
          offset,
          action + " sent a request without user action",
        );
        const clearedPreview = await effectiveHeaders.textContent();
        noSecret(clearedPreview);
        assert.doesNotMatch(clearedPreview, /^x-fixture:/imu);
        assert.match(clearedPreview, /^x-trace: keep-trace/imu);
        if (action !== "single") noSecret(await checkPreview());
        await button(panel, "Send").click();
        await panel.getByText("Response details", { exact: true }).waitFor();
        assert.equal(received.length, offset + 1);
        const receipt = received.at(-1);
        assert.deepEqual(receipt.sensitive, expectedHeaders);
        assert.equal(
          receipt.target,
          (action === "target" ? second : first).address().port,
        );
        assert.equal(receipt.trace, true);
        assert.deepEqual(receipt.topics, ["one", "two"]);
        const history = await page.evaluate(() =>
          localStorage.getItem("vext-docs-request-history"),
        );
        assert.ok(history);
        noSecret(history);
        const draft = JSON.parse(history)[0].input;
        assert.ok(draft);
        assert.equal(
          Object.hasOwn(draft, "headerRaw") || Object.hasOwn(draft, "queryRaw"),
          false,
        );
        assert.doesNotMatch(JSON.stringify(draft), /keep-trace|topic/u);
        await tab(panel, "History").click();
        const restore = panel.locator(".vext-docs-history-list button");
        await restore.first().click();
        await tab(panel, "Headers").click();
        const restored = panel.locator("textarea:visible");
        noSecret(await restored.inputValue());
        assert.equal(received.length, offset + 1);
        observations.push({
          action,
          explicitSends: 1,
          sensitiveHeaderCount: receipt.sensitive.length,
          preservedOrdinaryHeader: receipt.trace,
          preservedMultivaluedQuery: receipt.topics.length,
          effectiveHeadersRedacted: true,
          historyAndClipboardRedacted: true,
        });
      } finally {
        await context.close();
      }
    }
    return {
      case: "Docs Raw authorization clearing and target isolation",
      status: "PASS",
      observations,
    };
  } finally {
    await Promise.all(
      [first, second]
        .filter(Boolean)
        .map(
          (server) =>
            new Promise((resolve, reject) =>
              server.close((error) => (error ? reject(error) : resolve())),
            ),
        ),
    );
  }
}

export async function probeDocsLateAuth(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const sources = [
    { id: "first", label: "First source", default: true },
    { id: "second", label: "Second source" },
  ];
  const path = "/example-catalog/lookup";
  const id = "vext-docs-operation-get-example-catalog-lookup";
  const fixtureValue = "loopback-fixture-credential";
  const waitForSource = async (source) => {
    await page.evaluate(
      ({ id, source }) => {
        location.hash = "source=" + source + "&view=backend-api&id=" + id;
      },
      { id, source },
    );
    await page
      .getByRole("button", {
        name: sources.find(({ id }) => id === source).label,
        exact: true,
        pressed: true,
      })
      .waitFor();
    await page.locator("#" + id).waitFor();
  };
  let releaseResponse;
  const responseGate = new Promise((resolve) => {
    releaseResponse = resolve;
  });
  let reportRequest;
  const requestObserved = new Promise((resolve) => {
    reportRequest = resolve;
  });

  await page.addInitScript(() => {
    window.docsResponseSource = "";
    window.VextDocsHooks = {
      afterResponse({ source }) {
        window.docsResponseSource = source?.id;
      },
    };
  });
  await page.route("**/_vext/docs/config.json", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), sources },
    });
  });
  await page.route(/\/_vext\/docs\/openapi\.json(?:\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const first = url.searchParams.get("source") !== "second";
    url.search = "";
    const response = await route.fetch({ url: url.href });
    const document = await response.json();
    document.components ??= {};
    document.components.securitySchemes = first
      ? { fixture: { type: "apiKey", in: "query", name: "passcode" } }
      : {};
    document.paths[path].get.security = first ? [{ fixture: [] }] : [];
    await route.fulfill({ response, json: document });
  });
  await page.route(/\/_vext\/docs\/code\.json(?:\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    url.search = "";
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  await page.route(/\/example-catalog\/lookup\?/, async (route) => {
    const upstream = await route.fetch();
    const query = new URL(route.request().url()).searchParams;
    reportRequest({
      category: query.get("category"),
      receivedCredential: query.get("passcode") === fixtureValue,
      status: upstream.status(),
    });
    await responseGate;
    await route.fulfill({ response: upstream });
  });
  try {
    await page.goto(base + "/docs#source=first&view=backend-api&id=" + id);
    const operation = page.locator("#" + id);
    await operation.waitFor().catch(async (error) => {
      const readError = await page
        .locator(".vext-docs-error")
        .allTextContents();
      if (readError.length)
        throw new Error(readError.join(" / "), { cause: error });
      throw error;
    });
    const authorize = page.locator("#vext-docs-auth");
    await page.locator("#vext-docs-authorize").click();
    await authorize.locator('input[type="password"]').fill(fixtureValue);
    await authorize.getByRole("button", { name: "Apply", exact: true }).click();
    await authorize.locator("summary").click();

    const reader = operation.locator(".vext-docs-reader");
    await reader.getByRole("tab", { name: "Request examples" }).click();
    await reader
      .getByRole("button", { name: "All entries", exact: true })
      .click();
    const outgoing = page.waitForRequest(
      (request) => new URL(request.url()).pathname === path,
    );
    await reader
      .getByRole("button", { name: "Send example request", exact: true })
      .click();
    await outgoing;
    const packet = await requestObserved;
    assert.deepEqual(packet, {
      category: "country",
      receivedCredential: true,
      status: 200,
    });
    await waitForSource("second");
    releaseResponse();
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem("vext-docs-request-history") || "[]")
          .length === 1,
    );
    const evidence = await page.evaluate((fixture) => {
      const storage = localStorage.getItem("vext-docs-request-history") || "[]";
      const [entry] = JSON.parse(storage);
      return {
        hasOriginalScope: JSON.parse(entry.operationKey)[0] === "first",
        hasMaskedQuery: entry.url.includes("passcode=***"),
        retainedCredential: storage.includes(fixture),
        hookSource: window.docsResponseSource,
      };
    }, fixtureValue);
    assert.deepEqual(evidence, {
      hasOriginalScope: true,
      hasMaskedQuery: true,
      retainedCredential: false,
      hookSource: "first",
    });
    assert.equal(
      await reader.getByRole("button", { name: "Response preview" }).count(),
      0,
    );
    return {
      case: "Docs late replies retain source identity and redact source credentials",
      status: "PASS",
      ...packet,
      ...evidence,
    };
  } finally {
    releaseResponse();
    await context.close();
  }
}
