import assert from "node:assert/strict";

// Use the real generator hook so the document served to Chromium includes
// both text fields and binary parts without changing the server parser contract.
export async function writeUploadFixture(write) {
  await write(
    "src/plugins/upload-spec.mjs",
    `
    import { definePlugin } from "vextjs";
    export default definePlugin({ name: "upload-spec", setup(app) {
      app.hooks.on("openapi:afterGenerate", ({document}) => {
        const file = {type:"string", format:"binary", description:"Fixture file, up to 1 KiB."};
        for (const name of ["upload", "many"]) {
          const operation = document.paths["/internal/" + name]?.post;
          if (!operation) continue;
          operation.requestBody = {required:true,content:{
            "multipart/form-data":{
              encoding:{file:{contentType:"application/octet-stream"}},
              examples:{simple:{summary:"Plain fixture",value:{scene:"plain"}},
                alternate:{summary:"Alternate fixture",value:{scene:"alternate"}}},
              schema:{type:"object",required:["scene","file"],
                properties:{scene:{type:"string"}, file:name==="many"?{type:"array",items:file,description:file.description}:file}}},
            "application/json":{schema:{type:"object"}}
          }};
        }
        for (const [name,type] of Object.entries({json:"application/json",text:"text/plain",form:"application/x-www-form-urlencoded"})) {
          const operation = document.paths["/internal/" + name]?.post;
          const schema = name === "text" ? {type:"string"} : {
            type:"object", required:["scene"], properties:{scene:{type:"string"}}
          };
          if (operation) operation.requestBody = {content:{[type]:{schema}}};
        }
        return {document};
      });
    }});
  `,
  );
  await write(
    "src/routes/internal.mjs",
    `
    import assert from "node:assert/strict";
    import { defineRoutes } from "vextjs";
    export default defineRoutes(app => {
      let uploads = 0;
      app.get("/count", {}, async (_,res) => res.json({uploads}));
      const receive = async (req,res) => {
          uploads++;
          const type = req.headers["content-type"];
          assert.ok(type.startsWith("multipart/form-data; boundary="));
          assert.equal(req.headers["x-probe"], "keep");
          const data = await new Request("http://localhost", {method:"POST",headers:{"content-type":type},body:await req._getRawBodyBuffer()}).formData();
          assert.equal(data.get("scene"), "avatar");
          assert.equal(req.files.length, req.path.endsWith("/many")?2:1);
          for (const [i,f] of req.files.entries()) {
            assert.equal(f.fieldname,"file");
            assert.equal(f.filename,"probe"+i+".bin");
            assert.equal(f.mimetype,"application/octet-stream");
            assert.deepEqual(f.buffer,Buffer.concat([Buffer.from("upload-private"),Buffer.from([0,255,i])]));
          }
          res.json({uploads,echo:"upload-private"});
      };
      app.post("/upload", {multipart:{enabled:true,files:{file:{required:true}}}}, receive);
      app.post("/many", {multipart:{enabled:true,files:{file:{required:true}}}}, receive);
      app.post("/json", {}, async (req,res) => {assert.equal(req.body.scene,"avatar");res.json({ok:true})});
      app.post("/text", {}, async (req,res) => {assert.equal(await req._getRawBody(),"sample text");res.json({ok:true})});
      app.post("/form", {}, async (req,res) => {assert.equal(req.body.scene,"a+b");res.json({ok:true})});
    });
  `,
  );
}

export async function probeDocsUpload(browser, base) {
  const page = await browser.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  let sent = 0;
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => {
    if (/\/internal\/(upload|many)$/.test(r.url())) sent++;
  });
  const count = async () =>
    (await (await page.request.get(base + "/internal/count")).json()).data
      .uploads;
  await page.addInitScript(() => {
    window.VextDocsHooks = {
      beforeRequest({ request }) {
        if (!(request.body instanceof FormData)) return;
        request.body.delete("file");
        if (request.target.endsWith("/many")) throw new Error("probe fallback");
        return { headers: { "Content-Type": "multipart/form-data" } };
      },
    };
  });
  await page.goto(base + "/docs");
  await page
    .locator(".vext-docs-overview-grid")
    .getByRole("button", { name: /^HTTP API \d+$/ })
    .click();
  async function open(name) {
    await page
      .getByRole("button", {
        name: new RegExp("^(GET|POST) /internal/" + name + "$"),
      })
      .click();
    const operation = page
      .locator("article")
      .filter({ has: page.getByText("/internal/" + name, { exact: true }) });
    await operation
      .getByRole("button", { name: "Try it out", exact: true })
      .click();
    const id = await operation.getAttribute("id");
    return page.locator('.vext-docs-tryout[data-operation="' + id + '"]');
  }
  const tab = (panel, name) =>
    panel
      .getByRole("tab", {
        name: ["Params", "Headers"].includes(name)
          ? new RegExp("^" + name + "(?: \\(\\d+\\))?$")
          : name,
        exact: true,
      })
      .click();
  const click = (panel) =>
    panel.getByRole("button", { name: "Send", exact: true }).click();
  const success = async (panel, name) => {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === base + "/internal/" + name),
      click(panel),
    ]);
    assert.equal(response.status(), 200, await response.text());
    await panel
      .locator(".vext-docs-response-summary")
      .filter({ hasText: "200 OK" })
      .waitFor();
  };
  for (const [i, name] of ["upload", "many"].entries()) {
    const panel = await open(name);
    await tab(panel, "Headers");
    await panel.getByText("Raw headers JSON fallback").click();
    await panel
      .locator("textarea:visible")
      .fill('{"X-Probe":"keep","Content-Type":"multipart/form-data"}');
    await tab(panel, "Body");
    const scene = panel.locator('input[name="scene"]');
    const file = panel.locator('input[type="file"]');
    assert.equal(await file.evaluate((el) => el.multiple), i === 1);
    for (const [name, value] of [
      ["Plain fixture", "plain"],
      ["Alternate fixture", "alternate"],
    ]) {
      await panel.getByRole("button", { name, exact: true }).click();
      assert.equal(await scene.inputValue(), value);
      assert.equal(await file.evaluate((input) => input.files.length), 0);
      await panel
        .getByText("Filled scene. Choose the matching file before sending.", {
          exact: true,
        })
        .waitFor();
    }
    assert.equal(sent, i);
    await panel.getByText(/application\/octet-stream.*up to 1 KiB/u).waitFor();
    await scene.fill("avatar");
    await click(panel);
    await panel
      .locator(".vext-docs-tryout-status")
      .filter({ hasText: "Required field: file" })
      .waitFor();
    await panel
      .locator(".vext-docs-file-error")
      .getByText("Required field: file", { exact: true })
      .waitFor();
    assert.equal(await file.getAttribute("aria-invalid"), "true");
    await tab(panel, "Body");
    const chooser = page.waitForEvent("filechooser");
    await file.click();
    await (
      await chooser
    ).setFiles(
      Array.from({ length: i + 1 }, (_, j) => ({
        name: "probe" + j + ".bin",
        mimeType: "application/octet-stream",
        buffer: Buffer.concat([
          Buffer.from("upload-private"),
          Buffer.from([0, 255, j]),
        ]),
      })),
    );
    await scene.fill("");
    await click(panel);
    await panel
      .locator(".vext-docs-tryout-status")
      .filter({ hasText: "Required field: scene" })
      .waitFor();
    assert.equal(sent, i);
    assert.equal(await count(), i);
    await tab(panel, "Body");
    await scene.fill("avatar");
    await tab(panel, "Samples");
    assert.match(await panel.innerText(), /-F /);
    await success(panel, name);
    assert.equal(sent, i + 1);
    assert.equal(await count(), i + 1);
    const history = await page.evaluate(() =>
      localStorage.getItem("vext-docs-request-history"),
    );
    assert.ok(history && history.includes("avatar"));
    assert.doesNotMatch(history, /upload-private|probe[01]\.bin/);
    await tab(panel, "Body");
    await panel.getByLabel("Content type").selectOption("application/json");
    await tab(panel, "History");
    await panel.locator(".vext-docs-history-list button").first().click();
    await tab(panel, "Body");
    assert.equal(await file.evaluate((el) => el.files.length), 0);
    assert.equal(await scene.inputValue(), "avatar");
  }
  for (const [name, body] of Object.entries({
    count: null,
    json: '{"scene":"avatar"}',
    text: "sample text",
    form: "scene=a%2Bb",
  })) {
    const panel = await open(name);
    if (body !== null) {
      await tab(panel, "Body");
      await panel.getByLabel("Request body").fill(body);
    }
    await success(panel, name);
  }
  assert.deepEqual(errors, []);
  await page.close();
  const mobile = [
    ...(await probeMobileDocsUpload(browser, base, 390)),
    ...(await probeMobileDocsUpload(browser, base, 335)),
  ];
  const navigation = await probeDocsNavigation(browser, base);
  return {
    case: "Docs uploads, required fields, history, GET, JSON, text and form",
    status: "PASS",
    mobile,
    navigation,
  };
}

export async function probeDocsNavigation(browser, base) {
  const results = [];
  const failures = [];
  async function check(
    name,
    width,
    run,
    anchor = "vext-docs-operation-post-internal-upload",
  ) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    try {
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === base
          ? route.continue()
          : route.abort(),
      );
      await context.route("**/_vext/docs/code.json", (route) =>
        route.fulfill({
          json: {
            items: [
              {
                id: "service:probe#inspect",
                kind: "service",
                title: "Fixture service",
              },
              {
                id: "locale:probe",
                kind: "locale",
                title: "Fixture locale",
                sourceFile: "src/locales/probe.ts",
              },
            ],
          },
        }),
      );
      const page = await context.newPage();
      page.setDefaultTimeout(6500);
      const errors = [];
      const writes = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => {
        if (request.method() === "POST")
          writes.push(new URL(request.url()).pathname);
      });
      await page.addInitScript(() => {
        let sends = 0;
        window.VextDocsHooks = {
          beforeRequest() {
            sends++;
          },
        };
        window.docsNavigationSends = () => sends;
      });
      await page.goto(base + "/docs#" + anchor);
      const operation = page.locator(
        "#vext-docs-operation-post-internal-upload",
      );
      await operation
        .getByRole("button", { name: "Try it out", exact: true })
        .click();
      const console = page.locator(
        '.vext-docs-tryout[data-operation="vext-docs-operation-post-internal-upload"]',
      );
      const file = console.locator('input[type="file"]');
      const scene = console.locator('input[name="scene"]');
      await scene.fill("unsent navigation draft");
      const original = await file.elementHandle();
      const locationAndHistory = () =>
        page.evaluate(() => [location.hash, history.length]);
      const initialRoute = await locationAndHistory();
      const selected = {
        name: "navigation.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("fixture"),
      };
      const select = () => file.setInputFiles(selected);
      const preserved = async (names) => {
        assert.deepEqual(await locationAndHistory(), initialRoute);
        assert.ok(
          await file.evaluate((node, previous) => node === previous, original),
        );
        assert.deepEqual(
          await file.evaluate((node) => Array.from(node.files, (f) => f.name)),
          names,
        );
        assert.equal(await scene.inputValue(), "unsent navigation draft");
        assert.equal(await console.getAttribute("open"), "");
      };
      const nav = page.locator("#vext-docs-nav");
      const categoryCaret = (label) =>
        nav.getByRole("button", { name: "Toggle " + label, exact: true });
      await run({
        page,
        nav,
        console,
        select,
        preserved,
        categoryCaret,
        locationAndHistory,
        initialRoute,
      });
      assert.deepEqual(writes, []);
      assert.equal(await page.evaluate(() => window.docsNavigationSends()), 0);
      assert.deepEqual(errors, []);
      results.push(name);
    } catch (error) {
      failures.push(new Error(name + ": " + error.message, { cause: error }));
    } finally {
      await context.close();
    }
  }
  await check(
    "Desktop category caret and name have separate behavior",
    1440,
    async ({
      page,
      nav,
      console,
      select,
      preserved,
      categoryCaret,
      locationAndHistory,
      initialRoute,
    }) => {
      const services = nav
        .locator(".vext-docs-nav-button")
        .filter({ hasText: "Services" });
      // Click the visual arrow directly so this also exercises the old nested span.
      const arrow = nav
        .locator(".vext-docs-nav-button, .vext-docs-nav-category")
        .filter({ hasText: /^Services\s*1$/u })
        .locator(".vext-docs-nav-caret")
        .first();
      assert.equal(
        await nav
          .locator(".vext-docs-nav-button")
          .filter({ hasText: "Models" })
          .locator(".vext-docs-nav-caret")
          .count(),
        0,
      );
      await select();
      await arrow.click();
      assert.deepEqual(
        await locationAndHistory(),
        initialRoute,
        "the Services arrow must keep the current hash and history",
      );
      await preserved(["navigation.txt"]);
      const toggle = categoryCaret("Services");
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      assert.ok(
        await toggle.evaluate((node) => node === document.activeElement),
      );
      await toggle.press("Space");
      assert.equal(await toggle.getAttribute("aria-expanded"), "true");
      await nav.getByRole("button", { name: "inspect", exact: true }).waitFor();
      await preserved(["navigation.txt"]);
      const more = nav.getByText("More documentation", { exact: true });
      await more.evaluate((node) => {
        if (!node.parentElement.open) node.click();
      });
      const local = categoryCaret("Locales");
      await local.press("Enter");
      assert.equal(await local.getAttribute("aria-expanded"), "false");
      await local.press("Space");
      await preserved(["navigation.txt"]);
      await page
        .getByRole("button", { name: "Collapse all", exact: true })
        .click();
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      await page
        .getByRole("button", { name: "Expand all", exact: true })
        .click();
      assert.equal(await toggle.getAttribute("aria-expanded"), "true");
      await preserved(["navigation.txt"]);
      await services.click();
      await page
        .locator("article.vext-docs-code-item")
        .getByText("Fixture service", { exact: true })
        .waitFor();
      await console.waitFor({ state: "detached" });
      await page.goBack();
      await page
        .getByRole("button", { name: "Try it out", exact: true })
        .click();
      assert.equal(
        await console
          .locator("input[type=file]")
          .evaluate((node) => node.files.length),
        0,
      );
      await page.goForward();
      await page
        .locator("article.vext-docs-code-item")
        .getByText("Fixture service", { exact: true })
        .waitFor();
    },
  );
  await check(
    "Filtered subgroup toggles independently of its normal state",
    1440,
    async ({ page, nav, select, preserved }) => {
      const search = page.getByRole("searchbox", {
        name: "Search documentation",
      });
      const branch = nav.getByRole("button", {
        name: "Toggle internal",
        exact: true,
      });
      const leaf = nav.getByRole("button", {
        name: "POST /internal/upload",
        exact: true,
      });
      await branch.click();
      assert.equal(await leaf.count(), 0);
      await select();
      await search.fill("internal");
      await leaf.waitFor();
      await branch.click();
      assert.equal(
        await leaf.count(),
        0,
        "a filtered branch should collapse immediately",
      );
      await branch.press("Enter");
      await leaf.waitFor();
      await preserved(["navigation.txt"]);
      await page.getByRole("button", { name: "Reset", exact: true }).click();
      assert.equal(
        await leaf.count(),
        0,
        "Reset should restore the original collapsed branch",
      );
      await branch.press("Space");
      await leaf.waitFor();
      await preserved(["navigation.txt"]);
      await page
        .getByRole("combobox", { name: "Search categories", exact: true })
        .selectOption("backend-api");
      await leaf.waitFor();
      await search.fill("no local documentation matches");
      await nav
        .getByText("No matching documentation", { exact: true })
        .waitFor();
      await nav
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      assert.ok(
        await search.evaluate((node) => node === document.activeElement),
      );
      await leaf.waitFor();
      const separator = page.getByRole("separator", {
        name: "Resize navigation",
        exact: true,
      });
      const width = Number(await separator.getAttribute("aria-valuenow"));
      await separator.press("ArrowRight");
      assert.equal(
        Number(await separator.getAttribute("aria-valuenow")),
        width + 12,
      );
      await preserved(["navigation.txt"]);
    },
  );
  await check(
    "Reading mode keeps the current upload editor",
    1440,
    async ({ page, select, preserved }) => {
      const mode = page.locator("#vext-docs-reading-mode");
      const changeMode = async (next) => {
        await page
          .getByRole("button", { name: "Settings", exact: true })
          .click();
        await mode.click();
        assert.equal(await mode.getAttribute("aria-pressed"), String(next));
      };
      await select();
      await changeMode(true);
      await page.locator("#vext-docs-operation-post-internal-many").waitFor();
      await preserved(["navigation.txt"]);
      await changeMode(false);
      assert.equal(
        await page.locator("#vext-docs-operation-post-internal-many").count(),
        0,
      );
      await preserved(["navigation.txt"]);
    },
  );
  await check(
    "Reselecting the current operation from a response deep link keeps the editor",
    1440,
    async ({ nav, select, preserved }) => {
      await select();
      const leaf = nav.getByRole("button", {
        name: "POST /internal/upload",
        exact: true,
      });
      assert.equal(await leaf.getAttribute("aria-current"), "location");
      await leaf.click();
      await preserved(["navigation.txt"]);
    },
    "vext-docs-operation-post-internal-upload-response-200",
  );
  await check(
    "Mobile category arrow preserves the open editor before and after file selection",
    390,
    async ({ page, select, preserved, categoryCaret }) => {
      const menu = page.getByRole("button", { name: "Menu", exact: true });
      for (const names of [[], ["navigation.txt"]]) {
        if (names.length) await select();
        await menu.click();
        const toggle = categoryCaret("Services");
        const expanded = await toggle.getAttribute("aria-expanded");
        await toggle.click();
        assert.equal(
          await toggle.getAttribute("aria-expanded"),
          String(expanded === "false"),
        );
        assert.equal(await menu.getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Escape");
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        await preserved(names);
      }
    },
  );
  if (failures.length) throw new AggregateError(failures, "Docs navigation");
  return results;
}

async function probeMobileDocsUpload(browser, base, width) {
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    colorScheme: width === 335 ? "dark" : "light",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const sources = [
    { id: "first", label: "First upload source", default: true },
    { id: "second", label: "Second upload source" },
  ];
  await page.route("**/_vext/docs/config.json", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), sources },
    });
  });
  for (const name of ["openapi", "code"]) {
    await page.route("**/_vext/docs/" + name + ".json?*", async (route) => {
      const url = new URL(route.request().url());
      url.search = "";
      await route.fulfill({ response: await route.fetch({ url: url.href }) });
    });
  }
  const item = (name) =>
    page.locator("#vext-docs-operation-post-internal-" + name);
  const console = (name) =>
    page.locator(
      '.vext-docs-tryout[data-operation="vext-docs-operation-post-internal-' +
        name +
        '"]',
    );
  const source = async (id, name) => {
    const chosen = page.locator(
      ".vext-docs-source-switcher button[aria-pressed=true]",
    );
    await chosen.waitFor({ state: "attached" });
    const label = sources.find((entry) => entry.id === id).label;
    if ((await chosen.textContent()) !== label) {
      await page
        .locator(".vext-docs-header")
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      await page
        .getByRole("tab", { name: "Request server", exact: true })
        .click();
      await page
        .locator("#vext-docs-server-settings")
        .getByRole("button", { name: label, exact: true })
        .click();
      await chosen.filter({ hasText: label }).waitFor({ state: "attached" });
    }
    await page.evaluate(
      ({ id, name }) => {
        location.hash =
          "source=" +
          id +
          "&view=backend-api&id=vext-docs-operation-post-internal-" +
          name;
      },
      { id, name },
    );
    await item(name).waitFor();
  };
  const tab = (panel, label) =>
    panel
      .getByRole("tab", {
        name: ["Params", "Headers"].includes(label)
          ? new RegExp("^" + label + "(?: \\(\\d+\\))?$")
          : label,
        exact: true,
      })
      .click();
  const choose = async (input, n) => {
    const open = page.waitForEvent("filechooser");
    await input.click();
    await (
      await open
    ).setFiles(
      Array.from({ length: n }, (_, index) => ({
        name: "probe" + index + ".bin",
        mimeType: "application/octet-stream",
        buffer: Buffer.concat([
          Buffer.from("upload-private"),
          Buffer.from([0, 255, index]),
        ]),
      })),
    );
  };
  const identify = (input, initial) =>
    input.evaluate(
      (node, previous) => ({
        same: node === previous,
        files: Array.from(node.files, ({ name, size }) => [name, size]),
      }),
      initial,
    );
  const count = async () =>
    (await (await page.request.get(base + "/internal/count")).json()).data
      .uploads;
  const results = [];
  try {
    await page.goto(
      base +
        "/docs#source=first&view=backend-api&id=vext-docs-operation-post-internal-upload",
    );
    for (const [name, fileCount] of [
      ["upload", 1],
      ["many", 2],
    ]) {
      await source("first", name);
      const current = console(name);
      const operation = item(name);
      const open = () =>
        operation
          .getByRole("button", { name: "Try it out", exact: true })
          .click();
      const file = current.locator('input[type="file"]');
      await open();
      await tab(current, "Headers");
      await current.getByText("Raw headers JSON fallback").click();
      await current.locator("textarea:visible").fill('{"X-Probe":"keep"}');
      await tab(current, "Body");
      const scene = current.locator('input[name="scene"]');
      await scene.fill("avatar");
      const beforeSelection = await file.evaluate((node) => ({
        height: node.getBoundingClientRect().height,
        width: node.getBoundingClientRect().width,
        pseudoBorder: getComputedStyle(node, "::file-selector-button")
          .borderTopWidth,
      }));
      await scene.press("Tab");
      const focus = await file.evaluate((node) => ({
        keyboardFocused:
          node === document.activeElement && node.matches(":focus-visible"),
        outline: getComputedStyle(node).outlineWidth,
      }));
      assert.deepEqual(focus, { keyboardFocused: true, outline: "2px" });
      await choose(file, fileCount);
      const styledFile = await file.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const button = getComputedStyle(node, "::file-selector-button");
        return {
          height: rect.height,
          width: rect.width,
          overflow: node.scrollWidth - node.clientWidth,
          border: button.borderTopWidth,
          radius: button.borderRadius,
          background: button.backgroundColor,
        };
      });
      assert.ok(Math.abs(styledFile.height - 37.1) <= 1);
      assert.equal(styledFile.height, beforeSelection.height);
      assert.equal(styledFile.width, beforeSelection.width);
      assert.ok(styledFile.overflow <= 1);
      assert.equal(beforeSelection.pseudoBorder, "1px");
      assert.equal(styledFile.border, "1px");
      assert.equal(styledFile.radius, "6px");
      const identity = await file.elementHandle();
      const expected = {
        same: true,
        files: Array.from({ length: fileCount }, (_, i) => [
          "probe" + i + ".bin",
          17,
        ]),
      };
      assert.deepEqual(await identify(file, identity), expected);
      assert.equal(await page.evaluate(() => innerWidth), width);
      await current.locator(":scope > summary").click();
      await current.waitFor({ state: "hidden" });
      await open();
      assert.deepEqual(await identify(file, identity), expected);
      const responses = operation.getByRole("tab", {
        name: "Responses",
        exact: true,
      });
      assert.equal(await responses.isVisible(), false);
      await current.locator(":scope > summary").click();
      await current.waitFor({ state: "hidden" });
      await responses.click();
      assert.equal(await responses.getAttribute("aria-selected"), "true");
      await open();
      assert.deepEqual(await identify(file, identity), expected);
      await page
        .getByRole("button", { name: "Switch to Chinese", exact: true })
        .click();
      await page
        .getByRole("button", { name: "切换到英文", exact: true })
        .waitFor();
      assert.deepEqual(await identify(file, identity), expected);
      assert.equal(await page.evaluate(() => innerWidth), width);
      await page.setViewportSize({ width: 844, height: width });
      assert.deepEqual(await identify(file, identity), expected);
      await page.setViewportSize({ width, height: 844 });
      assert.deepEqual(await identify(file, identity), expected);
      await page
        .getByRole("button", { name: "切换到英文", exact: true })
        .click();
      const before = await count();
      const response = page.waitForResponse(
        (reply) => reply.url() === base + "/internal/" + name,
      );
      await current.getByRole("button", { name: "Send", exact: true }).click();
      assert.equal((await response).status(), 200);
      await current.getByText("200 OK", { exact: false }).first().waitFor();
      assert.equal(await count(), before + 1);
      await tab(current, "History");
      await current.locator(".vext-docs-history-list button").first().click();
      await tab(current, "Body");
      assert.equal(await file.evaluate((node) => node.files.length), 0);
      await choose(file, fileCount);
      const selectedBeforeSource = await file.elementHandle();
      await source("second", name);
      await open();
      assert.deepEqual(await identify(file, selectedBeforeSource), {
        same: false,
        files: [],
      });
      await source("first", name);
      await open();
      assert.deepEqual(await identify(file, selectedBeforeSource), {
        same: false,
        files: [],
      });
      await choose(file, fileCount);
      const selectedBeforeNavigation = await file.elementHandle();
      const other = name === "upload" ? "many" : "upload";
      await source("first", other);
      await source("first", name);
      await open();
      assert.deepEqual(await identify(file, selectedBeforeNavigation), {
        same: false,
        files: [],
      });
      await identity.dispose();
      await selectedBeforeSource.dispose();
      await selectedBeforeNavigation.dispose();
      results.push({
        operation: name,
        width,
        files: expected.files.map(([filename, bytes]) => ({ filename, bytes })),
        fileCount,
        localSends: 1,
        echoedContentVerified: true,
        picker: { ...styledFile, ...focus },
      });
    }
    assert.deepEqual(errors, []);
    return results;
  } finally {
    await context.close();
  }
}
